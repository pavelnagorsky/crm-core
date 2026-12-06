import { Injectable, Logger } from '@nestjs/common';
import { Prisma, SmsMessage } from '@prisma/client';
import { NewSmsMessage } from '../interfaces/new-sms-message.interface.js';
import { SmsMessageService } from './sms-message.service.js';
import { SmsQueueService } from './sms-queue.service.js';

/** Puts SMS into the queue: the row and its job commit together. */
@Injectable()
export class SmsOutboxService {
  private readonly logger = new Logger(SmsOutboxService.name);

  constructor(
    private readonly messages: SmsMessageService,
    private readonly queue: SmsQueueService,
  ) {}

  /** Both exist only if `tx` commits. */
  async enqueue(
    message: NewSmsMessage,
    tx: Prisma.TransactionClient,
  ): Promise<SmsMessage> {
    const row = await this.messages.create(message, tx);
    await this.queue.send([{ messageId: row.id, sendAt: row.sendAt }], tx);
    this.logger.log(
      `sms queued: messageId=${row.id} kind=${row.kind} sendAt=${row.sendAt.toISOString()}`,
    );
    return row;
  }
}
