import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { BotDrafts } from '../services/bot-drafts.service.js';

@Injectable()
export class ClientBotDraftsCron {
  private readonly logger = new Logger(ClientBotDraftsCron.name);

  constructor(private readonly drafts: BotDrafts) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async run(): Promise<void> {
    const count = await this.drafts.deleteOld();
    if (count) this.logger.log(`old drafts of client bots removed: ${count}`);
  }
}
