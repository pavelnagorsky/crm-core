import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { AssistantActionsService } from '../services/assistant-actions.service.js';
import { AssistantRequestsService } from '../services/assistant-requests.service.js';

@Injectable()
export class AssistantChatCron {
  private readonly logger = new Logger(AssistantChatCron.name);

  constructor(
    private readonly requests: AssistantRequestsService,
    private readonly actions: AssistantActionsService,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async closeLost(): Promise<void> {
    const requests = await this.requests.closeLost();
    const actions = await this.actions.closeLost();
    if (requests || actions)
      this.logger.warn(
        `lost assistant work closed: requests=${requests} actions=${actions}`,
      );
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async eraseOldTexts(): Promise<void> {
    const count = await this.requests.eraseOldTexts();
    if (count) this.logger.log(`old assistant texts erased: count=${count}`);
  }
}
