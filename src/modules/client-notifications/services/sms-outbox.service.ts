import { Injectable, Logger } from '@nestjs/common';
import { CronExpression } from '@nestjs/schedule';
import { Prisma, SmsMessage } from '@prisma/client';
import { randomUUID } from 'crypto';
import { subMonths } from 'date-fns';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import {
  SMS_LOG_RETENTION_MONTHS,
  SMS_ORPHAN_AFTER_MS,
  SMS_ORPHAN_BATCH,
} from '../constants/sms-queue.constants.js';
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

  /** Hands over SMS written while the queue was down. */
  @ExclusiveCron(CronExpression.EVERY_MINUTE)
  async dispatchOrphans(): Promise<void> {
    if (!this.queue.ready) return;
    const orphans = await this.messages.findOrphans(
      new Date(Date.now() - SMS_ORPHAN_AFTER_MS),
      SMS_ORPHAN_BATCH,
    );
    let dispatched = 0;
    for (const message of orphans) {
      const jobId = randomUUID();
      await this.messages
        .transaction(async (tx) => {
          if (await this.messages.assignJob(message.id, jobId, tx)) {
            await this.queue.send(
              [{ messageId: message.id, jobId, sendAt: message.sendAt }],
              tx,
            );
            dispatched++;
          }
        })
        .catch((error: unknown) =>
          this.logger.error(
            `Failed to queue a waiting SMS: messageId=${message.id}`,
            error instanceof Error ? error.stack : String(error),
          ),
        );
    }
    if (dispatched) this.logger.log(`waiting SMS queued: count=${dispatched}`);
  }

  /** Phones are personal data: the log keeps 12 months. */
  @ExclusiveCron(CronExpression.EVERY_DAY_AT_4AM)
  async purgeOld(): Promise<void> {
    const count = await this.messages.deleteCreatedBefore(
      subMonths(new Date(), SMS_LOG_RETENTION_MONTHS),
    );
    if (count) this.logger.log(`old SMS removed from the log: count=${count}`);
  }
}
