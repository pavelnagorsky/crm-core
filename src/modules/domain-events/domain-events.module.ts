import { Global, Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { JobQueueModule } from '../../shared/queue/job-queue.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { DomainEventsFacade } from './domain-events.facade.js';
import { DomainEventsCron } from './jobs/domain-events.cron.js';
import { DomainEventDeadLetters } from './services/domain-event-dead-letters.service.js';
import { DomainEventInbox } from './services/domain-event-inbox.service.js';
import { DomainEventMetrics } from './services/domain-event-metrics.service.js';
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
    DomainEventInbox,
    DomainEventDeadLetters,
    DomainEventsFacade,
    DomainEventMetrics,
    DomainEventRelay,
    DomainEventSubscribers,
    DomainEventsCron,
  ],
  exports: [DomainEventPublisher, DomainEventInbox, DomainEventsFacade],
})
export class DomainEventsModule {}
