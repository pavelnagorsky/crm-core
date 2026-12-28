import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { ClientBotConfig } from '../../client-bot/services/client-bot-config.service.js';
import { DialogSessions } from '../services/dialog-sessions.service.js';
import { DialogIntake } from '../services/dialog-intake.service.js';
import { DialogRequests } from '../services/dialog-requests.service.js';
import { DialogTurns } from '../services/dialog-turns.service.js';

@Injectable()
export class ClientDialogsCron {
  private readonly logger = new Logger(ClientDialogsCron.name);

  constructor(
    private readonly requests: DialogRequests,
    private readonly turns: DialogTurns,
    private readonly dialogs: DialogSessions,
    private readonly intake: DialogIntake,
    private readonly bots: ClientBotConfig,
  ) {}

  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async closeLost(): Promise<void> {
    if (!this.bots.enabled) return;
    const lost = await this.requests.lost();
    for (const request of lost)
      try {
        await this.turns.giveUp(request);
      } catch (error) {
        // The others go on.
        this.logger.error(
          `lost client dialogue request is not closed: requestId=${request.id} error=${String(error)}`,
        );
      }
    if (lost.length)
      this.logger.warn(`lost client dialogues closed: count=${lost.length}`);
  }

  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async requeueOverdue(): Promise<void> {
    if (!this.bots.enabled) return;
    const count = await this.intake.requeueOverdue();
    if (count) this.logger.warn(`overdue client questions: count=${count}`);
  }

  @ExclusiveCron(CronExpression.EVERY_5_MINUTES)
  async returnLeft(): Promise<void> {
    if (this.bots.enabled) await this.dialogs.giveBackLeft();
  }

  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async deleteOld(): Promise<void> {
    const count = await this.dialogs.deleteOld();
    if (count) this.logger.log(`old client dialogues removed: count=${count}`);
  }
}
