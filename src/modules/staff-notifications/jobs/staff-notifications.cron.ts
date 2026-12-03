import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { subDays } from 'date-fns';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import {
  STAFF_NOTIFICATION_ORPHAN_AFTER_MS,
  STAFF_NOTIFICATION_ORPHAN_BATCH,
  STAFF_NOTIFICATION_RETENTION_DAYS,
} from '../constants/staff-notification-queue.constants.js';
import { StaffNotificationDeliveryService } from '../services/staff-notification-delivery.service.js';
import { StaffNotificationService } from '../services/staff-notification.service.js';

/** Delivers what the queue missed and forgets old notifications. */
@Injectable()
export class StaffNotificationsCron {
  private readonly logger = new Logger(StaffNotificationsCron.name);

  constructor(
    private readonly rows: StaffNotificationService,
    private readonly delivery: StaffNotificationDeliveryService,
  ) {}

  /** Rows due over a minute ago and still waiting: their job never came (the queue was down). */
  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async deliverOverdue(now = new Date()): Promise<number> {
    const overdue = await this.rows.findOverdue(
      new Date(now.getTime() - STAFF_NOTIFICATION_ORPHAN_AFTER_MS),
      STAFF_NOTIFICATION_ORPHAN_BATCH,
    );
    for (const row of overdue)
      await this.delivery
        .process(row.id, now)
        .catch((error: unknown) =>
          this.logger.error(
            `Failed to deliver an overdue staff notification: id=${row.id}`,
            error instanceof Error ? error.stack : String(error),
          ),
        );
    if (overdue.length)
      this.logger.log(`overdue staff notifications: count=${overdue.length}`);
    return overdue.length;
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(now = new Date()): Promise<number> {
    const count = await this.rows.deleteCreatedBefore(
      subDays(now, STAFF_NOTIFICATION_RETENTION_DAYS),
    );
    if (count)
      this.logger.log(`old staff notifications removed: count=${count}`);
    return count;
  }
}
