import { Injectable } from '@nestjs/common';
import { StaffNotification } from '@prisma/client';
import { subDays } from 'date-fns';
import { JobOutbox } from '../../../shared/queue/job-outbox/decorators/job-outbox.decorator.js';
import { JobOutboxKind } from '../../../shared/queue/job-outbox/interfaces/job-outbox-kind.interface.js';
import {
  STAFF_NOTIFICATION_ORPHAN_AFTER_MS,
  STAFF_NOTIFICATION_ORPHAN_BATCH,
  STAFF_NOTIFICATION_RETENTION_DAYS,
} from '../constants/staff-notification-queue.constants.js';
import { StaffNotificationDeliveryService } from './staff-notification-delivery.service.js';
import { StaffNotificationService } from './staff-notification.service.js';

/** Rows due over a minute ago and still waiting: their job never came. They are delivered directly, the queue is not needed. */
@Injectable()
@JobOutbox()
export class StaffNotificationJobOutbox implements JobOutboxKind<StaffNotification> {
  readonly name = 'staff notifications';
  readonly orphanAfterMs = STAFF_NOTIFICATION_ORPHAN_AFTER_MS;
  readonly batchSize = STAFF_NOTIFICATION_ORPHAN_BATCH;
  readonly needsQueue = false;

  constructor(
    private readonly rows: StaffNotificationService,
    private readonly delivery: StaffNotificationDeliveryService,
  ) {}

  findOrphans(before: Date, take: number): Promise<StaffNotification[]> {
    return this.rows.findOverdue(before, take);
  }

  async handOver(row: StaffNotification): Promise<boolean> {
    await this.delivery.process(row.id, new Date());
    return true;
  }

  purge(): Promise<number> {
    return this.rows.deleteCreatedBefore(
      subDays(new Date(), STAFF_NOTIFICATION_RETENTION_DAYS),
    );
  }
}
