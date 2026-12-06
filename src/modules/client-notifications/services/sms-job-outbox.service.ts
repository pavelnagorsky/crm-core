import { Injectable } from '@nestjs/common';
import { SmsMessage } from '@prisma/client';
import { randomUUID } from 'crypto';
import { subMonths } from 'date-fns';
import { JobOutbox } from '../../../shared/queue/job-outbox/decorators/job-outbox.decorator.js';
import { JobOutboxKind } from '../../../shared/queue/job-outbox/interfaces/job-outbox-kind.interface.js';
import {
  SMS_LOG_RETENTION_MONTHS,
  SMS_ORPHAN_AFTER_MS,
  SMS_ORPHAN_BATCH,
} from '../constants/sms-queue.constants.js';
import { SmsMessageService } from './sms-message.service.js';
import { SmsQueueService } from './sms-queue.service.js';

/** SMS written while the queue was down: handed over once it is back. Phones are personal data: the log keeps 12 months. */
@Injectable()
@JobOutbox()
export class SmsJobOutbox implements JobOutboxKind<SmsMessage> {
  readonly name = 'SMS';
  readonly orphanAfterMs = SMS_ORPHAN_AFTER_MS;
  readonly batchSize = SMS_ORPHAN_BATCH;
  readonly needsQueue = true;

  constructor(
    private readonly messages: SmsMessageService,
    private readonly queue: SmsQueueService,
  ) {}

  findOrphans(before: Date, take: number): Promise<SmsMessage[]> {
    return this.messages.findOrphans(before, take);
  }

  handOver(message: SmsMessage): Promise<boolean> {
    const jobId = randomUUID();
    return this.messages.transaction(async (tx) => {
      if (!(await this.messages.assignJob(message.id, jobId, tx))) return false;
      await this.queue.send(
        [{ messageId: message.id, jobId, sendAt: message.sendAt }],
        tx,
      );
      return true;
    });
  }

  purge(): Promise<number> {
    return this.messages.deleteCreatedBefore(
      subMonths(new Date(), SMS_LOG_RETENTION_MONTHS),
    );
  }
}
