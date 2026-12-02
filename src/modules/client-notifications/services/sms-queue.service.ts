import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { fromPrisma, JobWithMetadata } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  SMS_DEAD_LETTER_OPTIONS,
  SMS_DEAD_LETTER_QUEUE,
  SMS_QUEUE,
  SMS_QUEUE_OPTIONS,
  SMS_WORKER_CONCURRENCY,
} from '../constants/sms-queue.constants.js';
import { SmsJobData } from '../interfaces/sms-job-data.interface.js';
import { SmsDeliveryService } from './sms-delivery.service.js';

/** pg-boss transport of client SMS: a job only says which SmsMessage to send and when. */
@Injectable()
export class SmsQueueService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(SmsQueueService.name);
  private readonly worker: boolean;
  private working = false;

  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly delivery: SmsDeliveryService,
    config: ConfigService,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
  }

  get ready(): boolean {
    return this.jobQueue.ready;
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.jobQueue.onReady(async (boss) => {
      await boss.createQueue(SMS_DEAD_LETTER_QUEUE, SMS_DEAD_LETTER_OPTIONS);
      await boss.updateQueue(SMS_DEAD_LETTER_QUEUE, SMS_DEAD_LETTER_OPTIONS);
      const options = { ...SMS_QUEUE_OPTIONS, deadLetter: SMS_DEAD_LETTER_QUEUE };
      await boss.createQueue(SMS_QUEUE, options);
      // createQueue leaves an existing queue as it was; this applies changed options.
      await boss.updateQueue(SMS_QUEUE, options);
      if (!this.worker) return;
      await boss.work(
        SMS_QUEUE,
        { localConcurrency: SMS_WORKER_CONCURRENCY, includeMetadata: true },
        async ([job]: JobWithMetadata<SmsJobData>[]) =>
          this.delivery.process(job.data.messageId, {
            jobId: job.id,
            lastAttempt: job.retryCount >= job.retryLimit,
          }),
      );
      await boss.work(
        SMS_DEAD_LETTER_QUEUE,
        { includeMetadata: true },
        async ([job]: JobWithMetadata<SmsJobData>[]) =>
          this.delivery.abandon(job.data.messageId, job.sourceId),
      );
      this.working = true;
      this.logger.log('SMS workers started');
    });
  }

  /** Lets SMS being sent finish while the database is still connected. */
  async onModuleDestroy(): Promise<void> {
    if (!this.working) return;
    this.working = false;
    await this.jobQueue.boss.offWork(SMS_QUEUE, { wait: true });
    await this.jobQueue.boss.offWork(SMS_DEAD_LETTER_QUEUE, { wait: true });
  }

  /** Jobs exist only if `tx` commits. */
  async send(
    jobs: { messageId: string; jobId: string; sendAt: Date }[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!jobs.length) return;
    await this.jobQueue.boss.insert(
      SMS_QUEUE,
      jobs.map((job) => ({
        id: job.jobId,
        data: { messageId: job.messageId } satisfies SmsJobData,
        startAfter: job.sendAt,
      })),
      { db: fromPrisma(tx) },
    );
  }
}
