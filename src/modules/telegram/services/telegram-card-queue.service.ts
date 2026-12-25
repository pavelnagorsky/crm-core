import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { fromPrisma, JobWithMetadata } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { ensureQueue } from '../../../shared/queue/ensure-queue.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  TELEGRAM_CARD_DEAD_LETTER_OPTIONS,
  TELEGRAM_CARD_DEAD_LETTER_QUEUE,
  TELEGRAM_CARD_QUEUE,
  TELEGRAM_CARD_QUEUE_OPTIONS,
  TELEGRAM_CARD_WORKER_CONCURRENCY,
  TELEGRAM_CARD_WORKER_POLLING_SECONDS,
} from '../constants/telegram-card-queue.constants.js';
import { TelegramCardJobData } from '../interfaces/telegram-card-job-data.type.js';
import { TelegramCardJob } from '../interfaces/telegram-card-job.interface.js';
import { TelegramCardSender } from './telegram-card-sender.service.js';
import { TelegramSettings } from './telegram-settings.service.js';

/** pg-boss transport of cards. A job says which card to bring up to date; its singleton key is the card. */
@Injectable()
export class TelegramCardQueueService implements OnApplicationBootstrap {
  private readonly logger = new Logger(TelegramCardQueueService.name);
  private readonly worker: boolean;

  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly sender: TelegramCardSender,
    private readonly settings: TelegramSettings,
    config: ConfigService,
  ) {
    this.worker =
      settings.enabled &&
      runsBackgroundWork(config.get<IAppConfig>('app')!.role);
    // In the constructor: the replay on start may run before this service boots.
    if (this.worker)
      jobQueue.watchDeadLetter(
        TELEGRAM_CARD_QUEUE,
        TELEGRAM_CARD_DEAD_LETTER_QUEUE,
      );
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.settings.enabled) return;
    await this.jobQueue.onReady(async (boss) => {
      await ensureQueue(
        boss,
        TELEGRAM_CARD_DEAD_LETTER_QUEUE,
        TELEGRAM_CARD_DEAD_LETTER_OPTIONS,
      );
      await ensureQueue(boss, TELEGRAM_CARD_QUEUE, {
        ...TELEGRAM_CARD_QUEUE_OPTIONS,
        deadLetter: TELEGRAM_CARD_DEAD_LETTER_QUEUE,
      });
      if (!this.worker) return;
      await boss.work(
        TELEGRAM_CARD_QUEUE,
        {
          localConcurrency: TELEGRAM_CARD_WORKER_CONCURRENCY,
          pollingIntervalSeconds: TELEGRAM_CARD_WORKER_POLLING_SECONDS,
          includeMetadata: true,
        },
        async ([job]: JobWithMetadata<TelegramCardJobData>[]) => this.work(job),
      );
      this.logger.log('Telegram card worker started');
    });
  }

  /** One attempt; the last failed one is logged before pg-boss gives the job up. */
  async work(
    job: Pick<
      JobWithMetadata<TelegramCardJobData>,
      'id' | 'data' | 'retryCount' | 'retryLimit'
    >,
  ): Promise<void> {
    try {
      const postponed = await this.sender.process(job.data);
      if (postponed !== null)
        await this.jobQueue.boss.send(TELEGRAM_CARD_QUEUE, job.data, {
          singletonKey: singletonKeyOf(job.data),
          startAfter: postponed,
        });
    } catch (error) {
      if (job.retryCount >= job.retryLimit)
        this.logger.error(
          `job lost: queue=${TELEGRAM_CARD_QUEUE} jobId=${job.id} ${'cardId' in job.data ? `cardId=${job.data.cardId}` : 'kind=replaced'} error=${error instanceof Error ? error.message : String(error)}`,
        );
      throw error;
    }
  }

  /** With `tx` the jobs exist only if it commits. */
  async send(
    jobs: TelegramCardJob[],
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    if (!jobs.length) return;
    await this.jobQueue.boss.insert(
      TELEGRAM_CARD_QUEUE,
      jobs.map(({ data, startAfter }) => ({
        data,
        singletonKey: singletonKeyOf(data),
        ...(startAfter && { startAfter }),
      })),
      tx && { db: fromPrisma(tx) },
    );
  }
}

function singletonKeyOf(data: TelegramCardJobData): string {
  return 'cardId' in data ? data.cardId : `replaced:${data.replaced.chatId}`;
}
