import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { TelegramAccessSweep } from '../services/telegram-access-sweep.service.js';
import { TelegramCardsService } from '../services/telegram-cards.service.js';
import { TelegramConnectService } from '../services/telegram-connect.service.js';

@Injectable()
export class TelegramCleanupCron {
  private readonly logger = new Logger(TelegramCleanupCron.name);

  constructor(
    private readonly connecting: TelegramConnectService,
    private readonly cards: TelegramCardsService,
    private readonly sweep: TelegramAccessSweep,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_HOUR)
  async deleteTokens(): Promise<void> {
    const count = await this.connecting.deleteExpiredTokens();
    if (count) this.logger.log(`old telegram links removed: count=${count}`);
  }

  @ExclusiveCron(CronExpression.EVERY_10_MINUTES)
  async sweepAccess(): Promise<void> {
    const count = await this.sweep.run();
    if (count) this.logger.log(`telegram access changed: people=${count}`);
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async deleteCards(): Promise<void> {
    const count = await this.cards.deleteOld();
    if (count) this.logger.log(`old telegram cards removed: count=${count}`);
  }
}
