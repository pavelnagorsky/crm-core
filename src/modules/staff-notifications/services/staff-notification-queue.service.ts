import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { fromPrisma, Job } from 'pg-boss';
import { runsBackgroundWork } from '../../../config/app-role.config.js';
import { IAppConfig } from '../../../config/interfaces/app-config.interface.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import {
  STAFF_NOTIFICATION_QUEUE,
  STAFF_NOTIFICATION_QUEUE_OPTIONS,
  STAFF_NOTIFICATION_WORKER_CONCURRENCY,
} from '../constants/staff-notification-queue.constants.js';
import { StaffNotificationJobData } from '../interfaces/staff-notification-job-data.interface.js';
import { StaffNotificationDeliveryService } from './staff-notification-delivery.service.js';

/**
 * pg-boss transport of staff notifications: a job says which row to deliver and when. A row
 * postponed by a later change gets a new job; the old one finds it not due and does nothing.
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
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.jobQueue.onReady(async (boss) => {
      await boss.createQueue(
        STAFF_NOTIFICATION_QUEUE,
        STAFF_NOTIFICATION_QUEUE_OPTIONS,
      );
      // createQueue leaves an existing queue as it was; this applies changed options.
      await boss.updateQueue(
        STAFF_NOTIFICATION_QUEUE,
        STAFF_NOTIFICATION_QUEUE_OPTIONS,
      );
      if (!this.worker) return;
      await boss.work(
        STAFF_NOTIFICATION_QUEUE,
        { localConcurrency: STAFF_NOTIFICATION_WORKER_CONCURRENCY },
        async ([job]: Job<StaffNotificationJobData>[]) =>
          this.delivery.process(job.data.notificationId),
      );
      this.working = true;
      this.logger.log('Staff notification worker started');
    });
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.working) return;
    this.working = false;
    await this.jobQueue.boss.offWork(STAFF_NOTIFICATION_QUEUE, {
      wait: true,
    });
  }

  /**
   * Jobs exist only if `tx` commits. While the queue is down nothing is queued: the overdue
   * rows are delivered by the cron.
   */
  async send(
    jobs: { notificationId: string; startAfter: Date }[],
    tx: Prisma.TransactionClient,
  ): Promise<void> {
    if (!jobs.length || !this.jobQueue.ready) return;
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
