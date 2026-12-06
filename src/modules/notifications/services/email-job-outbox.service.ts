import { Injectable } from '@nestjs/common';
import { EmailMessage } from '@prisma/client';
import { randomUUID } from 'crypto';
import { DatabaseService } from '../../../database/database.service.js';
import { JobOutbox } from '../../../shared/queue/job-outbox/decorators/job-outbox.decorator.js';
import { JobOutboxKind } from '../../../shared/queue/job-outbox/interfaces/job-outbox-kind.interface.js';
import {
  EMAIL_LOG_RETENTION_DAYS,
  EMAIL_ORPHAN_AFTER_MS,
} from '../constants/email-queue.constants.js';
import { EmailLogService } from './email-log.service.js';
import { EmailQueueService } from './email-queue.service.js';

const DAY_MS = 24 * 60 * 60_000;

/** Emails logged while the queue was down, or retried then: handed over once it is back. */
@Injectable()
@JobOutbox()
export class EmailJobOutbox implements JobOutboxKind<EmailMessage> {
  readonly name = 'emails';
  readonly orphanAfterMs = EMAIL_ORPHAN_AFTER_MS;
  readonly batchSize = 100;
  readonly needsQueue = true;

  constructor(
    private readonly db: DatabaseService,
    private readonly log: EmailLogService,
    private readonly queue: EmailQueueService,
  ) {}

  findOrphans(before: Date, take: number): Promise<EmailMessage[]> {
    return this.log.findOrphans(before, take);
  }

  handOver(message: EmailMessage): Promise<boolean> {
    const jobId = randomUUID();
    return this.db.$transaction(async (tx) => {
      if (!(await this.log.assignJob(message.id, jobId, tx))) return false;
      await this.queue.send([{ messageId: message.id, jobId }], tx);
      return true;
    });
  }

  purge(): Promise<number> {
    return this.log.deleteQueuedBefore(
      new Date(Date.now() - EMAIL_LOG_RETENTION_DAYS * DAY_MS),
    );
  }
}
