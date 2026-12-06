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
import { ensureQueue } from '../../../shared/queue/ensure-queue.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  STAFF_NOTIFICATION_DEAD_LETTER_OPTIONS,
  STAFF_NOTIFICATION_DEAD_LETTER_QUEUE,
  STAFF_NOTIFICATION_QUEUE,
  STAFF_NOTIFICATION_QUEUE_OPTIONS,
  STAFF_NOTIFICATION_WORKER_CONCURRENCY,
} from '../constants/staff-notification-queue.constants.js';
import { StaffNotificationJobData } from '../interfaces/staff-notification-job-data.interface.js';
import { StaffNotificationDeliveryService } from './staff-notification-delivery.service.js';

/**
 * pg-boss transport of staff notifications: a job says which row to deliver and when. A row
 * postponed by a later change gets a new job; the old one finds it not due and does nothing. A
 * job given up after its last attempt is logged as `job lost` and goes back to the queue on the
 * hourly dead-letter replay; delivery is idempotent.
 */
@Injectable()
export class StaffNotificationQueueService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(StaffNotificationQueueService.name);
  private readonly worker: boolean;
  private working = false;

  constructor(
    private readonly jobQueue: JobQueueService,
    private readonly delivery: StaffNotificationDeliveryService,
    config: ConfigService,
  ) {
    this.worker = runsBackgroundWork(config.get<IAppConfig>('app')!.role);
    // In the constructor: the replay on start may run before this service boots.
    if (this.worker)
      jobQueue.watchDeadLetter(
        STAFF_NOTIFICATION_QUEUE,
        STAFF_NOTIFICATION_DEAD_LETTER_QUEUE,
      );
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.jobQueue.onReady(async (boss) => {
      await ensureQueue(
        boss,
        STAFF_NOTIFICATION_DEAD_LETTER_QUEUE,
        STAFF_NOTIFICATION_DEAD_LETTER_OPTIONS,
      );
      await ensureQueue(boss, STAFF_NOTIFICATION_QUEUE, {
        ...STAFF_NOTIFICATION_QUEUE_OPTIONS,
        deadLetter: STAFF_NOTIFICATION_DEAD_LETTER_QUEUE,
      });
      if (!this.worker) return;
      await boss.work(
        STAFF_NOTIFICATION_QUEUE,
        {
          localConcurrency: STAFF_NOTIFICATION_WORKER_CONCURRENCY,
          includeMetadata: true,
        },
        async ([job]: JobWithMetadata<StaffNotificationJobData>[]) =>
          this.work(job),
      );
      this.working = true;
      this.logger.log('Staff notification worker started');
    });
  }

  /** One delivery; the last failed attempt is logged before pg-boss gives the job up. */
  async work(
    job: Pick<
      JobWithMetadata<StaffNotificationJobData>,
      'id' | 'data' | 'retryCount' | 'retryLimit'
    >,
  ): Promise<void> {
    try {
      await this.delivery.process(job.data.notificationId);
    } catch (error) {
      if (job.retryCount >= job.retryLimit)
        this.logger.error(
          `job lost: queue=${STAFF_NOTIFICATION_QUEUE} jobId=${job.id} notificationId=${job.data.notificationId} error=${error instanceof Error ? error.message : String(error)}`,
        );
      throw error;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.working) return;
    this.working = false;
    await this.jobQueue.boss.offWork(STAFF_NOTIFICATION_QUEUE, {
      wait: true,
    });
  }

  /** Jobs exist only if `tx` commits. */
  async send(
    jobs: { notificationId: string; startAfter: Date }[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!jobs.length) return;
    await this.jobQueue.boss.insert(
      STAFF_NOTIFICATION_QUEUE,
      jobs.map((job) => ({
        data: {
          notificationId: job.notificationId,
        } satisfies StaffNotificationJobData,
        startAfter: job.startAfter,
      })),
      { db: fromPrisma(tx) },
    );
  }
}
