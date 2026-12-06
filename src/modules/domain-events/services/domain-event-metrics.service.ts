import { Injectable, Logger } from '@nestjs/common';
import { Counter, Gauge } from 'prom-client';
import { MetricsService } from '../../../shared/metrics/metrics.service.js';
import { JobQueueService } from '../../../shared/queue/job-queue.service.js';

/**
 * `klendo_domain_events_lost_total{queue,type}`: events whose handler failed on the last attempt, or
 * whose version the subscriber does not handle.
 * pg-boss gives the job up, so nobody reacted to the event: the alert wants a person to look.
 *
 * `klendo_domain_events_dead_letter{queue}`: jobs waiting in the dead-letter queue of each
 * subscriber, read on every scrape from the counts pg-boss keeps (refreshed by its monitor, every
 * 60 s). Reported only by the process that works the queues, like `klendo_job_queue_jobs`.
 */
@Injectable()
export class DomainEventMetrics {
  private readonly logger = new Logger(DomainEventMetrics.name);
  private readonly lost: Counter<'queue' | 'type'>;
  /** Subscriber queue by the name of its dead-letter queue. */
  private readonly deadLetters = new Map<string, string>();

  constructor({ registry }: MetricsService, jobQueue: JobQueueService) {
    this.lost = new Counter({
      name: 'klendo_domain_events_lost_total',
      help: 'Domain events whose handler failed on the last attempt or whose version is not handled.',
      labelNames: ['queue', 'type'],
      registers: [registry],
    });
    const deadLetters = this.deadLetters;
    const logger = this.logger;
    new Gauge({
      name: 'klendo_domain_events_dead_letter',
      help: 'Jobs in the dead-letter queue of a domain event subscriber, waiting for a replay.',
      labelNames: ['queue'],
      registers: [registry],
      async collect() {
        this.reset();
        if (!deadLetters.size || !jobQueue.ready) return;
        try {
          for (const queue of await jobQueue.boss.getQueues([
            ...deadLetters.keys(),
          ]))
            this.set(
              { queue: deadLetters.get(queue.name) ?? queue.name },
              queue.queuedCount,
            );
        } catch (error) {
          logger.warn(`Dead-letter metrics unavailable: ${String(error)}`);
        }
      },
    });
  }

  eventLost(queue: string, type: string): void {
    this.lost.inc({ queue, type });
  }

  /** Reports the size of this dead-letter queue under the subscriber queue it belongs to. */
  watchDeadLetter(queue: string, deadLetter: string): void {
    this.deadLetters.set(deadLetter, queue);
  }
}
