import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { fromPrisma } from 'pg-boss';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { ASSISTANT_REQUEST_QUEUE } from '../constants/assistant-chat.constants.js';

/** Puts questions into the queue; `AssistantWorkerService` takes them. */
@Injectable()
export class AssistantQueueService {
  constructor(private readonly jobQueue: JobQueueService) {}

  /** The job exists only if the transaction commits. */
  async send(requestId: string, tx: Prisma.TransactionClient): Promise<void> {
    await this.jobQueue.boss.insert(
      ASSISTANT_REQUEST_QUEUE,
      [{ data: { requestId } }],
      { db: fromPrisma(tx) },
    );
  }
}
