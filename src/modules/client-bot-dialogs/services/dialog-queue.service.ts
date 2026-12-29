import { Injectable } from '@nestjs/common';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { CLIENT_BOT_DIALOG_QUEUE } from '../constants/dialog-queue.constants.js';
import { ClientDialogJob } from '../interfaces/client-dialog-job.interface.js';

/** Puts questions into the queue; `DialogWorker` takes them. */
@Injectable()
export class DialogQueue {
  constructor(private readonly jobQueue: JobQueueService) {}

  async send(job: ClientDialogJob, startAfter: Date): Promise<void> {
    await this.jobQueue.insert(CLIENT_BOT_DIALOG_QUEUE, [
      { data: job, startAfter },
    ]);
  }
}
