import { Injectable, Logger } from '@nestjs/common';
import {
  GroupSeriesMemberStatus,
  GroupSeriesStatus,
  LocationFeature,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { LocationHoursService } from '../../../location/hours/services/location-hours.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { GROUP_SERIES_HORIZON_DAYS } from '../../constants/group-sessions.constants.js';
import { seriesDates, sessionInterval } from '../../rules/series-dates.rules.js';
import { GroupSessionEventsService } from '../events/group-session-events.service.js';
import { GroupSessionStore } from './group-session-store.service.js';

/**
 * Keeps the sessions of every active series created `GROUP_SERIES_HORIZON_DAYS` ahead (tech plan,
 * 6.1). A busy staff member does not stop it: nobody would see the error at night, and a missed
 * day would leave the group without a class; «Требует внимания» shows the overlap.
 */
@Injectable()
export class GroupSeriesGenerator {
  private readonly logger = new Logger(GroupSeriesGenerator.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly hours: LocationHoursService,
    private readonly store: GroupSessionStore,
    private readonly events: GroupSessionEventsService,
  ) {}

  /** Every series that is due; one that fails is logged and left for the next night. */
  async extendAll(now = new Date()): Promise<number> {
    // The local day is at most one day ahead of UTC; extend() checks it exactly.
    const horizon = TimeUtils.addDaysStr(
      TimeUtils.zonedDateStr(now, 'UTC'),
      GROUP_SERIES_HORIZON_DAYS + 1,
    );
    const due = await this.db.groupSeries.findMany({
      where: {
        status: GroupSeriesStatus.ACTIVE,
        generatedUntil: { lt: TimeUtils.dateOnly(horizon) },
        OR: [
          { endsOn: null },
          { endsOn: { gt: this.db.groupSeries.fields.generatedUntil } },
        ],
        location: {
          ...ACTIVE_LOCATION_WHERE,
          features: { has: LocationFeature.GROUPS },
        },
      },
      select: { id: true, locationId: true },
      orderBy: { generatedUntil: 'asc' },
    });
    let created = 0;
    for (const series of due) {
      try {
        created += await this.extend(series.locationId, series.id, now);
      } catch (error) {
        this.logger.error(
          `group series not extended: seriesId=${series.id}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    if (created) this.logger.log(`group sessions generated: count=${created}`);
    return created;
  }

  /** Sessions from the day after `generatedUntil` to the horizon; running it again adds nothing. */
  async extend(
    locationId: string,
    seriesId: string,
    now = new Date(),
  ): Promise<number> {
    const { timezone } = await this.locations.getLocale(locationId);
    const horizon = TimeUtils.addDaysStr(
      TimeUtils.zonedDateStr(now, timezone),
      GROUP_SERIES_HORIZON_DAYS,
    );
    return withTransactionRetry('group-series-extend', () =>
      this.db.$transaction(
        async (tx) => {
          await this.locations.lockActive(tx, locationId);
          await tx.$queryRaw`SELECT "id" FROM "GroupSeries" WHERE "id" = ${seriesId} FOR UPDATE`;
          const series = await tx.groupSeries.findUnique({
            where: { id: seriesId },
            include: {
              members: {
                where: { status: GroupSeriesMemberStatus.ACTIVE },
                select: { id: true },
                take: 1,
              },
            },
          });
          if (!series || series.status !== GroupSeriesStatus.ACTIVE) return 0;
          const from = TimeUtils.addDaysStr(
            TimeUtils.dateOnlyStr(series.generatedUntil),
            1,
          );
          const endsOn = series.endsOn
            ? TimeUtils.dateOnlyStr(series.endsOn)
            : null;
          const to = endsOn !== null && endsOn < horizon ? endsOn : horizon;
          if (from > to) return 0;
          const closed = new Set(
            await this.hours.closedDates(locationId, from, to, tx),
          );
          const dates = seriesDates(
            {
              weekdays: series.weekdays,
              startsOn: TimeUtils.dateOnlyStr(series.startsOn),
              endsOn,
            },
            from,
            to,
          ).filter((date) => !closed.has(date));
          const sessions = await this.store.insert(
            tx,
            {
              locationId,
              serviceId: series.serviceId,
              seriesId,
              createdByUserId: null,
              openedAt: series.members.length > 0 ? null : now,
            },
            dates.map((date) => ({
              staffId: series.staffId,
              seats: series.seats,
              seriesDate: date,
              ...sessionInterval(
                date,
                series.startMinute,
                series.durationMinutes,
                timezone,
              ),
            })),
          );
          await tx.groupSeries.update({
            where: { id: seriesId },
            data: { generatedUntil: TimeUtils.dateOnly(to) },
          });
          for (const session of sessions)
            await this.events.created(tx, session, SYSTEM_ACTOR, null);
          if (sessions.length > 0)
            await this.events.seriesExtended(
              tx,
              locationId,
              seriesId,
              sessions.map((session) => session.id),
            );
          return sessions.length;
        },
        { timeout: 30_000 },
      ),
    );
  }
}
