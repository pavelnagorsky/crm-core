import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  OnApplicationBootstrap,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Job } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { ensureQueue } from '../../../shared/queue/ensure-queue.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { ClientBotConfig } from '../../client-bot/services/client-bot-config.service.js';
import {
  BUSY_RETRY_MS,
  CLIENT_BOT_DIALOG_QUEUE,
  CLIENT_BOT_DIALOG_QUEUE_OPTIONS,
  DIALOG_POLLING_SECONDS,
  DIALOG_WORKER_CONCURRENCY,
} from '../constants/dialog-queue.constants.js';
import { ClientDialogJob } from '../interfaces/client-dialog-job.interface.js';
import { DialogQueue } from './dialog-queue.service.js';
import { DialogTurns } from './dialog-turns.service.js';

/** Takes questions of clients out of the queue. */
@Injectable()
export class DialogWorker
  implements OnApplicationBootstrap, BeforeApplicationShutdown
{
  private readonly logger = new Logger(DialogWorker.name);
  private readonly isWorker: boolean;
  private readonly running = new Set<Promise<void>>();

  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly queue: DialogQueue,
    private readonly turns: DialogTurns,
    private readonly bots: ClientBotConfig,
    config: ConfigService,
  ) {
    this.isWorker =
      bots.enabled && runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  async onApplicationBootstrap(): Promise<void> {
    if (!this.bots.enabled) return;
    await this.jobQueue.onReady(async (boss) => {
      await ensureQueue(
        boss,
        CLIENT_BOT_DIALOG_QUEUE,
        CLIENT_BOT_DIALOG_QUEUE_OPTIONS,
      );
      if (!this.isWorker) return;
      await boss.work(
        CLIENT_BOT_DIALOG_QUEUE,
        {
          localConcurrency: DIALOG_WORKER_CONCURRENCY,
          pollingIntervalSeconds: DIALOG_POLLING_SECONDS,
        },
        async ([job]: Job<ClientDialogJob>[]) => this.process(job.data),
      );
    });
  }

  /** `DialogSignals` breaks the answers off; here they are waited for, before the queue and the database stop. */
  async beforeApplicationShutdown(): Promise<void> {
    if (this.isWorker)
      await this.jobQueue.boss
        .offWork(CLIENT_BOT_DIALOG_QUEUE, { wait: false })
        .catch((error: unknown) =>
          this.logger.warn(`dialogue worker is not off: ${String(error)}`),
        );
    await Promise.allSettled(this.running);
  }

  async process(job: ClientDialogJob): Promise<void> {
    const work = this.run(job);
    this.running.add(work);
    try {
      await work;
    } finally {
      this.running.delete(work);
    }
  }

  private async run(job: ClientDialogJob): Promise<void> {
    if (await this.turns.answer(job)) return;
    await this.queue.send(job, new Date(Date.now() + BUSY_RETRY_MS));
  }
}
