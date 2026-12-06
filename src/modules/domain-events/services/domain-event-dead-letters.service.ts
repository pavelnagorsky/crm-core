import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { JobWithMetadata } from 'pg-boss';
import { DatabaseService } from '../../../database/database.service.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';
import { deadLetterQueueOf } from '../constants/domain-events.constants.js';
import { DomainEventMessage } from '../interfaces/domain-event-message.interface.js';
import { replayDomainEvent } from '../replay-domain-event.js';

/** Dead-letter jobs read in one page. */
const PAGE = 100;

/**
 * Hands the events every subscriber gave up to it again, the way `yarn events:replay` does: on start
 * (a deploy usually brings the fix) and every hour. Subscribers are idempotent, so a replay of an
 * event they handled meanwhile changes nothing. A replayed job leaves the dead-letter queue; if it
 * fails again, pg-boss puts it back there and the `domain event lost` alert fires again.
 */
@Injectable()
export class DomainEventDeadLetters {
  private readonly logger = new Logger(DomainEventDeadLetters.name);
  private readonly queues = new Set<string>();

  constructor(
    private readonly db: DatabaseService,
    private readonly jobQueue: JobQueueService,
  ) {}

  /** A subscriber queue whose dead letters are replayed. */
  watch(queue: string): void {
    this.queues.add(queue);
  }

  /** Replays every waiting dead letter, of events and of watched job queues; returns how many. */
  async replayAll(): Promise<number> {
    if (!this.jobQueue.ready) return 0;
    let replayed = 0;
    for (const queue of this.queues) replayed += await this.replayQueue(queue);
    if (replayed)
      this.logger.log(
        `dead-lettered domain events replayed: count=${replayed}`,
      );
    // Plain job queues watched for dead letters (staff notifications) go back with them.
    return replayed + (await this.jobQueue.replayDeadLetters());
  }

  private async replayQueue(queue: string): Promise<number> {
    const boss = this.jobQueue.boss;
    const deadLetter = deadLetterQueueOf(queue);
    // Read first, then replay: a page cursor must name a job that still exists.
    const jobs: JobWithMetadata<DomainEventMessage>[] = [];
    for (;;) {
      const page = await boss.findJobs<DomainEventMessage>(deadLetter, {
        queued: true,
        limit: PAGE,
        ...(jobs.length ? { after: jobs[jobs.length - 1].id } : {}),
      });
      jobs.push(...page);
      if (page.length < PAGE) break;
    }
    let replayed = 0;
    for (const job of jobs) {
      const { id: eventId, type, locationId } = job.data;
      try {
        await replayDomainEvent(this.db, boss, eventId, queue);
        replayed++;
      } catch (error) {
        if (!(error instanceof NotFoundException)) {
          // Stays in the dead-letter queue for the next run.
          this.logger.warn(
            `domain event replay failed: queue=${queue} type=${type} eventId=${eventId} locationId=${locationId ?? '-'} error=${error instanceof Error ? error.message : String(error)}`,
          );
          continue;
        }
        // The event is no longer kept: nothing can hand it over again.
        this.logger.error(
          `domain event lost for good: queue=${queue} type=${type} eventId=${eventId} locationId=${locationId ?? '-'} error=event not kept`,
        );
      }
      await boss.deleteJob(deadLetter, job.id);
    }
    return replayed;
  }
}
