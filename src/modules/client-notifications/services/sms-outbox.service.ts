import { Injectable, Logger } from '@nestjs/common';
import { Prisma, SmsMessage } from '@prisma/client';
import { randomUUID } from 'crypto';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { SmsMessageService } from './sms-message.service.js';
import { SmsQueueService } from './sms-queue.service.js';

/** Puts SMS into the queue: the row and its job commit together, missed ones are handed over later. */
@Injectable()
export class SmsOutboxService {
  private readonly logger = new Logger(SmsOutboxService.name);

  constructor(
    private readonly messages: SmsMessageService,
    private readonly queue: SmsQueueService,
  ) {}

  /** Inside `tx` both exist only if it commits. While the queue is down the row waits without a job. */
  async enqueue(
    message: NewSmsMessage,
    tx: Prisma.TransactionClient,
  ): Promise<SmsMessage> {
    const jobId = this.queue.ready ? randomUUID() : null;
    const row = await this.messages.create(message, jobId, tx);
    if (jobId)
      await this.queue.send(
        [{ messageId: row.id, jobId, sendAt: row.sendAt }],
        tx,
      );
    this.logger.log(
      `sms queued: messageId=${row.id} kind=${row.kind} sendAt=${row.sendAt.toISOString()}${jobId ? '' : ' (no queue)'}`,
    );
    return row;
  }
}
