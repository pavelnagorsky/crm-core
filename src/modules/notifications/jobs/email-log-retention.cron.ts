import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { subDays } from 'date-fns';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { EMAIL_LOG_RETENTION_DAYS } from '../constants/email-queue.constants.js';
import { EmailLogService } from '../services/email-log.service.js';

/** The delivery log keeps finished emails for 90 days. */
@Injectable()
export class EmailLogRetentionCron {
  private readonly logger = new Logger(EmailLogRetentionCron.name);

  constructor(private readonly log: EmailLogService) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async run(): Promise<void> {
    const count = await this.log.deleteQueuedBefore(
      subDays(new Date(), EMAIL_LOG_RETENTION_DAYS),
    );
    if (count) this.logger.log(`old emails removed: count=${count}`);
  }
}
