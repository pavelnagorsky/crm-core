import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ClientBotStatus } from '@prisma/client';
import { JobWithMetadata } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { DatabaseService } from '../../../database/database.service.js';
import { ensureQueue } from '../../../shared/queue/ensure-queue.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  CLIENT_BOT_SETUP_QUEUE,
  CLIENT_BOT_SETUP_QUEUE_OPTIONS,
} from '../constants/client-bot-queue.constants.js';
import { ClientBotCheckStatus } from '../enums/client-bot-check-status.enum.js';
import { ClientBotWorkStatus } from '../enums/client-bot-work-status.enum.js';
import { ClientBotSetupJob } from '../interfaces/client-bot-setup-job.interface.js';
import { ClientBotAccesses } from './client-bot-accesses.service.js';
import { ClientBotConfig } from './client-bot-config.service.js';
import { ClientBotHealth } from './client-bot-health.service.js';
import { ClientBotLookService } from './client-bot-look.service.js';
import { ClientBotProcessClient } from './client-bot-process.client.js';

/** Webhook, name, texts, commands and logo of a bot in Telegram. */
@Injectable()
export class ClientBotSetupService implements OnApplicationBootstrap {
  private readonly logger = new Logger(ClientBotSetupService.name);
  private readonly worker: boolean;

  constructor(
    private readonly db: DatabaseService,
    private readonly jobQueue: JobQueueService,
    private readonly looks: ClientBotLookService,
    private readonly accesses: ClientBotAccesses,
    private readonly health: ClientBotHealth,
    private readonly telegram: ClientBotProcessClient,
    private readonly bots: ClientBotConfig,
    config: ConfigService,
  ) {
    this.worker =
      bots.enabled && runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.bots.enabled) return;
    await this.jobQueue.onReady(async (boss) => {
      await ensureQueue(
        boss,
        CLIENT_BOT_SETUP_QUEUE,
        CLIENT_BOT_SETUP_QUEUE_OPTIONS,
      );
      if (!this.worker) return;
      await boss.work(
        CLIENT_BOT_SETUP_QUEUE,
        { includeMetadata: true },
        async ([job]: JobWithMetadata<ClientBotSetupJob>[]) => this.work(job),
      );
    });
  }

  async work(
    job: Pick<
      JobWithMetadata<ClientBotSetupJob>,
      'data' | 'retryCount' | 'retryLimit'
    >,
  ): Promise<void> {
    const { botId, task } = job.data;
    try {
      await this.run(job.data);
    } catch (error) {
      if (job.retryCount < job.retryLimit) throw error;
      this.logger.error(
        `client bot ${task} given up: botId=${botId} error=${error instanceof Error ? error.message : String(error)}`,
      );
      if (task === 'setup') await this.checkUnfinished(botId);
    }
  }

  /**
   * Telegram may refuse a name or a text for hours; a bot that answers people is not broken because of that. A silent
   * Telegram says nothing about a bot that has worked: the hourly check looks at it again.
   */
  private async checkUnfinished(botId: string): Promise<void> {
    const bot = await this.db.clientBot.findUnique({ where: { id: botId } });
    if (!bot) return;
    const checked = await this.telegram.check([this.accesses.of(bot)]);
    const status = checked.get(botId) ?? ClientBotCheckStatus.UNKNOWN;
    if (status === ClientBotCheckStatus.OK)
      await this.health.markWorking([botId]);
    else if (status === ClientBotCheckStatus.UNAUTHORIZED || !bot.checkedAt)
      await this.health.markBroken(botId, 'setup');
  }

  private async run({ botId, task }: ClientBotSetupJob): Promise<void> {
    const bot = await this.db.clientBot.findUnique({ where: { id: botId } });
    if (!bot) return;
    const isReplaced = bot.status === ClientBotStatus.REPLACED;
    if (isReplaced !== (task === 'teardown')) return;
    const access = this.accesses.of(bot);
    const status = isReplaced
      ? await this.telegram.teardown(access)
      : await this.telegram.setup(access, await this.looks.of(bot.brandId));
    if (status === ClientBotWorkStatus.RETRY)
      throw new Error('telegram is busy');
    if (status === ClientBotWorkStatus.OK) {
      if (!isReplaced) await this.health.markWorking([bot.id]);
      return;
    }
    // With a new token `renewToken` asks for the setup again.
    if (!isReplaced) await this.health.renewToken(bot);
  }
}
