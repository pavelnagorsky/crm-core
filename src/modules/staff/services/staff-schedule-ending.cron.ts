import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ServiceStatus, StaffStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { ACTIVE_LOCATION_WHERE } from '../../../shared/database/fragments/active-business.where.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { SYSTEM_ACTOR } from '../../domain-events/constants/system-actor.js';
import { DomainEventPublisher } from '../../domain-events/services/domain-event-publisher.service.js';
import { StaffScope } from '../enums/staff-scope.enum.js';
import { StaffScheduleEnding } from '../events/staff.events.js';
import { EndingSchedule } from '../interfaces/ending-schedule.interface.js';
import { staffScopeWhere } from '../rules/staff-scope.rules.js';
import {
  SCHEDULE_ENDING_DAYS_AHEAD,
  scheduleEndingDay,
} from '../rules/staff-schedule-ending.rules.js';

/**
 * At 10:00 of each location: active masters with active services whose last shift
 * (`StaffShift`, the rows availability reads) is 7 location days ahead with nothing after it,
 * one `StaffScheduleEnding` per location. Hourly at minute 0: the location is in its 10:00 hour
 * in exactly one run a day and `@ExclusiveCron` keeps that run to one process. Stateless: a
 * schedule extended later ends later and is announced again then.
 */
@Injectable()
export class StaffScheduleEndingCron {
  private readonly logger = new Logger(StaffScheduleEndingCron.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async announce(now = new Date()): Promise<number> {
    // Location days differ from the UTC day by at most one: a wider range, filtered below.
    const utcToday = TimeUtils.dateOnlyStr(now);
    const staff = await this.db.staff.findMany({
      where: {
        status: StaffStatus.ACTIVE,
        ...staffScopeWhere(StaffScope.PEOPLE),
        location: ACTIVE_LOCATION_WHERE,
        staffServices: { some: { service: { status: ServiceStatus.ACTIVE } } },
        shifts: {
          some: {
            date: {
              gte: TimeUtils.dateOnly(
                TimeUtils.addDaysStr(utcToday, SCHEDULE_ENDING_DAYS_AHEAD - 2),
              ),
              lte: TimeUtils.dateOnly(
                TimeUtils.addDaysStr(utcToday, SCHEDULE_ENDING_DAYS_AHEAD + 2),
              ),
            },
          },
        },
      },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        userId: true,
        name: true,
        locationId: true,
        location: { select: { timezone: true } },
        shifts: { orderBy: { date: 'desc' }, take: 1, select: { date: true } },
      },
    });

    const byLocation = new Map<string, EndingSchedule[]>();
    for (const member of staff) {
      const day = scheduleEndingDay(now, member.location.timezone);
      const last = member.shifts[0]?.date;
      if (!day || !last || TimeUtils.dateOnlyStr(last) !== day) continue;
      byLocation.set(member.locationId, [
        ...(byLocation.get(member.locationId) ?? []),
        {
          staffId: member.id,
          userId: member.userId,
          name: member.name,
          lastShiftDay: day,
        },
      ]);
    }

    let published = 0;
    for (const [locationId, ending] of byLocation) {
      try {
        await this.db.$transaction((tx) =>
          this.publisher.publish(tx, StaffScheduleEnding, {
            locationId,
            actor: SYSTEM_ACTOR,
            data: { staff: ending },
          }),
        );
        published++;
      } catch (error) {
        this.logger.error(
          `Schedule ending event failed: locationId=${locationId}`,
          error instanceof Error ? error.stack : String(error),
        );
      }
    }
    if (published)
      this.logger.log(`Schedule ending events published: count=${published}`);
    return published;
  }
}
