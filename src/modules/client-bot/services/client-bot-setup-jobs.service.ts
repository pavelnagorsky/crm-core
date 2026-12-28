import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { fromPrisma } from 'pg-boss';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { CLIENT_BOT_SETUP_QUEUE } from '../constants/client-bot-queue.constants.js';
import { ClientBotSetupJob } from '../interfaces/client-bot-setup-job.interface.js';

/** Asks to bring a bot in Telegram to what it must be; safe to repeat. */
@Injectable()
export class ClientBotSetupJobs {
  constructor(private readonly jobQueue: JobQueueService) {}

  /** With `tx` the job exists only if it commits. */
  async send(
    job: ClientBotSetupJob,
    tx?: Prisma.TransactionClient,
    startAfter?: Date,
  ): Promise<void> {
    await this.jobQueue.boss.insert(
      CLIENT_BOT_SETUP_QUEUE,
      [
        {
          data: job,
          singletonKey: `${job.task}:${job.botId}`,
          ...(startAfter && { startAfter }),
        },
      ],
      tx && { db: fromPrisma(tx) },
    );
  }
}
