import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { ConversationStore } from '../services/conversation-store.service.js';
import { ReplyPrompts } from '../services/reply-prompts.service.js';

@Injectable()
export class ConversationsCleanupCron {
  private readonly logger = new Logger(ConversationsCleanupCron.name);

  constructor(
    private readonly store: ConversationStore,
    private readonly prompts: ReplyPrompts,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async run(): Promise<void> {
    const conversations = await this.store.deleteOld();
    const prompts = await this.prompts.deleteOld();
    this.logger.log(
      `old conversations of client bots removed: conversations=${conversations} prompts=${prompts}`,
    );
  }
}
