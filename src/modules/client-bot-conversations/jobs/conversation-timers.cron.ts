import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { ConversationTimers } from '../services/conversation-timers.service.js';

@Injectable()
export class ConversationTimersCron {
  private readonly logger = new Logger(ConversationTimersCron.name);

  constructor(private readonly timers: ConversationTimers) {}

  @ExclusiveCron(CronExpression.EVERY_10_MINUTES)
  async run(): Promise<void> {
    const count = await this.timers.requeueOverdue();
    if (count) this.logger.warn(`conversation timers queued again: ${count}`);
  }
}
