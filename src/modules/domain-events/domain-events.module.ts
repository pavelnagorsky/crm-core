import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DomainEventsCron } from './jobs/domain-events.cron.js';
import { DomainEventPublisher } from './services/domain-event-publisher.service.js';
import { DomainEventRelay } from './services/domain-event-relay.service.js';
import { DomainEventSubscribers } from './services/domain-event-subscribers.service.js';

/**
 * Domain events: a module publishes a fact once (`DomainEventPublisher`), in the transaction of the
 * change, with its audit entry; subscribers (`@DomainEventSubscriber`, `@OnDomainEvent`) react on
 * their own queues. Global: any module may publish.
 */
@Global()
@Module({
  imports: [DiscoveryModule, AuditModule, JobQueueModule],
  providers: [
    DomainEventPublisher,
    DomainEventRelay,
    DomainEventSubscribers,
    DomainEventsCron,
  ],
  exports: [DomainEventPublisher],
})
export class DomainEventsModule {}
