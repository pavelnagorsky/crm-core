import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { subDays } from 'date-fns';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import {
  STAFF_NOTIFICATION_RETENTION_DAYS,
  WEEK_SUMMARY_RUN_RETENTION_DAYS,
} from '../constants/staff-notification-queue.constants.js';
import { StaffNotificationService } from '../services/staff-notification.service.js';
import { WeekSummaryRunService } from '../services/week-summary-run.service.js';

/** Notifications are read within days: the feed keeps 14 of them. */
@Injectable()
export class StaffNotificationRetentionCron {
  private readonly logger = new Logger(StaffNotificationRetentionCron.name);

  constructor(
    private readonly rows: StaffNotificationService,
    private readonly runs: WeekSummaryRunService,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async run(): Promise<void> {
    const count = await this.rows.deleteCreatedBefore(
      subDays(new Date(), STAFF_NOTIFICATION_RETENTION_DAYS),
    );
    if (count)
      this.logger.log(`old staff notifications removed: count=${count}`);
    await this.runs.deleteCreatedBefore(
      subDays(new Date(), WEEK_SUMMARY_RUN_RETENTION_DAYS),
    );
  }
}
