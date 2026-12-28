import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { fromPrisma, JobWithMetadata } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { ensureQueue } from '../../../shared/queue/ensure-queue.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  CLIENT_BOT_MESSAGE_QUEUE,
  CLIENT_BOT_MESSAGE_QUEUE_OPTIONS,
  CLIENT_BOT_MESSAGE_WORKER_CONCURRENCY,
  CLIENT_BOT_POLLING_SECONDS,
} from '../constants/client-bot-queue.constants.js';
import { ClientBotConfig } from './client-bot-config.service.js';
import { ClientBotSender } from './client-bot-sender.service.js';

/** pg-boss transport of messages: a job says which message to bring up to date. */
@Injectable()
export class ClientBotMessageQueue implements OnApplicationBootstrap {
  private readonly logger = new Logger(ClientBotMessageQueue.name);
  private readonly worker: boolean;

  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly sender: ClientBotSender,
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
        CLIENT_BOT_MESSAGE_QUEUE,
        CLIENT_BOT_MESSAGE_QUEUE_OPTIONS,
      );
      if (!this.worker) return;
      await boss.work(
        CLIENT_BOT_MESSAGE_QUEUE,
        {
          localConcurrency: CLIENT_BOT_MESSAGE_WORKER_CONCURRENCY,
          pollingIntervalSeconds: CLIENT_BOT_POLLING_SECONDS,
          includeMetadata: true,
        },
        async ([job]: JobWithMetadata<{ messageId: string }>[]) =>
          this.work(job),
      );
    });
  }

  /** The last failed attempt gives the message up, so the news goes another way. */
  async work(
    job: Pick<
      JobWithMetadata<{ messageId: string }>,
      'data' | 'retryCount' | 'retryLimit'
    >,
  ): Promise<void> {
    const { messageId } = job.data;
    try {
      const postponed = await this.sender.process(messageId);
      if (postponed !== null)
        await this.jobQueue.boss.send(
          CLIENT_BOT_MESSAGE_QUEUE,
          { messageId },
          { singletonKey: messageId, startAfter: postponed },
        );
    } catch (error) {
      if (job.retryCount < job.retryLimit) throw error;
      this.logger.error(
        `client bot message given up: messageId=${messageId} error=${error instanceof Error ? error.message : String(error)}`,
      );
      await this.sender.giveUp(messageId);
    }
  }

  /** With `tx` the jobs exist only if it commits. */
  async send(
    jobs: { messageId: string; startAfter?: Date }[],
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    if (!jobs.length) return;
    await this.jobQueue.boss.insert(
      CLIENT_BOT_MESSAGE_QUEUE,
      jobs.map(({ messageId, startAfter }) => ({
        data: { messageId },
        singletonKey: messageId,
        ...(startAfter && { startAfter }),
      })),
      tx && { db: fromPrisma(tx) },
    );
  }
}
