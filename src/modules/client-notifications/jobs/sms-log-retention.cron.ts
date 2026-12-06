import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { subMonths } from 'date-fns';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { SMS_LOG_RETENTION_MONTHS } from '../constants/sms-queue.constants.js';
import { SmsMessageService } from '../services/sms-message.service.js';

/** Phones are personal data: the SMS log keeps 12 months. */
@Injectable()
export class SmsLogRetentionCron {
  private readonly logger = new Logger(SmsLogRetentionCron.name);

  constructor(private readonly messages: SmsMessageService) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async run(): Promise<void> {
    const count = await this.messages.deleteCreatedBefore(
      subMonths(new Date(), SMS_LOG_RETENTION_MONTHS),
    );
    if (count) this.logger.log(`old SMS removed: count=${count}`);
  }
}
