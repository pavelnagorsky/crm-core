import { Injectable } from '@nestjs/common';
import { Counter } from 'prom-client';
import { MetricsService } from '../../../shared/metrics/metrics.service.js';

/**
 * `klendo_domain_events_lost_total{queue,type}`: events whose handler failed on the last attempt.
 * pg-boss gives the job up, so nobody reacted to the event: the alert wants a person to look.
 */
@Injectable()
export class DomainEventMetrics {
  private readonly lost: Counter<'queue' | 'type'>;

  constructor({ registry }: MetricsService) {
    this.lost = new Counter({
      name: 'klendo_domain_events_lost_total',
      help: 'Domain events whose handler failed on the last attempt.',
      labelNames: ['queue', 'type'],
      registers: [registry],
    });
  }

  eventLost(queue: string, type: string): void {
    this.lost.inc({ queue, type });
  }
}
