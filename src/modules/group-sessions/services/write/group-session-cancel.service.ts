import { Injectable } from '@nestjs/common';
import { GroupSeries, GroupSeriesStatus, GroupSession, Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { DatabaseService } from '../../../../database/database.service.js';
import { withTransactionRetry } from '../../../../shared/database/transactions/transaction-retry.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';
import { BookingOccupancyService } from '../../../bookings/services/read/booking-occupancy.service.js';
import { LocationService } from '../../../location/services/location.service.js';
import { CancelGroupSessionDto } from '../../dto/cancel-group-session.dto.js';
import { GroupSessionEventsService } from '../events/group-session-events.service.js';
import { GroupSessionAudit } from './group-session-audit.service.js';
import { GroupSessionCanceller } from './group-session-canceller.service.js';
import { GroupSessionLocks } from './group-session-locks.service.js';

/** Cancels a session, or it and the later ones: then the series ends (tech plan, 6.1). */
@Injectable()
export class GroupSessionCancelService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
    private readonly locks: GroupSessionLocks,
    private readonly canceller: GroupSessionCanceller,
    private readonly occupancy: BookingOccupancyService,
    private readonly events: GroupSessionEventsService,
    private readonly audits: GroupSessionAudit,
  ) {}

  async cancel(
    locationId: string,
    sessionId: string,
    dto: CancelGroupSessionDto,
    actor: AuditActor,
    now = new Date(),
  ): Promise<number> {
    const { timezone } = await this.locations.getLocale(locationId);
    const reason = dto.reason?.trim() || null;
    return withTransactionRetry('group-session-cancel', () =>
      this.db.$transaction(
        async (tx) => {
          await this.locations.lockActive(tx, locationId);
          const { session, series, sessions } = await this.locks.lockScope(
            tx,
            locationId,
            sessionId,
            dto.scope,
            dto.expectedVersion,
            now,
          );
          const audit = await this.audits.cancelled(
            tx,
            session,
            series !== null,
            reason,
          );
          const clientIds = series
            ? await this.occupancy.sessionClientIds(
                sessions.map((item) => item.id),
                tx,
              )
            : [];
          await this.canceller.cancel(tx, sessions, {
            actor,
            reason,
            withSeries: series !== null,
            freeDay: false,
            audit: series ? null : audit,
            now,
          });
          if (series) {
            const ended = await this.endSeries(tx, series, session, timezone);
            await this.events.seriesEnded(
              tx,
              ended,
              {
                operationId: randomUUID(),
                fromStartAt: session.startAt.toISOString(),
                clientIds,
              },
              reason,
              actor,
              audit,
            );
          }
          return sessions.length;
        },
        { timeout: 30_000 },
      ),
    );
  }

  /** The last day is the one before this session, never before the first one. */
  private endSeries(
    tx: Prisma.TransactionClient,
    series: GroupSeries,
    session: GroupSession,
    timezone: string,
  ): Promise<GroupSeries> {
    const before = TimeUtils.addDaysStr(
      TimeUtils.zonedDateStr(session.startAt, timezone),
      -1,
    );
    const first = TimeUtils.dateOnlyStr(series.startsOn);
    return tx.groupSeries.update({
      where: { id: series.id },
      data: {
        status: GroupSeriesStatus.ENDED,
        endsOn: TimeUtils.dateOnly(before > first ? before : first),
        version: { increment: 1 },
      },
    });
  }
}
