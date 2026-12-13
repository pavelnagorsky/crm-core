import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { BonusDailyService } from '../services/bonus-daily.service.js';

/** Hourly: the daily bonus work of every brand whose hour came (docs/loyalty-stage2-api.md, section 9). */
@Injectable()
export class BonusDailyJob {
  private readonly logger = new Logger(BonusDailyJob.name);

  constructor(private readonly daily: BonusDailyService) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async run(): Promise<void> {
    const result = await this.daily.runOnce(new Date());
    if (result.expired || result.reviewed || result.expiringTold || result.levelExpiringTold)
      this.logger.log(
        `bonuses: expired=${result.expired} reviewed=${result.reviewed} expiring=${result.expiringTold} levelExpiring=${result.levelExpiringTold}`,
      );
  }
}
