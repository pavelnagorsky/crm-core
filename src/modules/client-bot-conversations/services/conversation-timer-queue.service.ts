import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { fromPrisma } from 'pg-boss';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { CONVERSATION_TIMER_QUEUE } from '../constants/conversation-queue.constants.js';
import { ConversationTimerJob } from '../interfaces/conversation-timer-job.interface.js';

/** Puts the next step of a conversation into the queue; `ConversationTimers` takes it. */
@Injectable()
export class ConversationTimerQueue {
  constructor(private readonly jobQueue: JobQueueService) {}

  async send(
    job: ConversationTimerJob,
    startAfter: Date,
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    await this.jobQueue.boss.insert(
      CONVERSATION_TIMER_QUEUE,
      [{ data: job, startAfter }],
      tx && { db: fromPrisma(tx) },
    );
  }
}
