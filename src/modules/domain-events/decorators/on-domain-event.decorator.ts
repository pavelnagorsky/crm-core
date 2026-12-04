import { SetMetadata } from '@nestjs/common';
import {
  DOMAIN_EVENT_SUBSCRIBER,
  ON_DOMAIN_EVENT,
} from '../constants/domain-events.constants.js';
import { DomainEventType } from '../interfaces/domain-event-type.interface.js';

/**
 * A provider that reacts to domain events. `queue` is its own pg-boss queue: its own retries, and its
 * failures do not hold up other subscribers.
 */
export const DomainEventSubscriber = (queue: string): ClassDecorator =>
  SetMetadata(DOMAIN_EVENT_SUBSCRIBER, queue);

/** The method handles events of these types; it gets a `DomainEventMessage`. */
export const OnDomainEvent = (
  ...types: DomainEventType<unknown>[]
): MethodDecorator => SetMetadata(ON_DOMAIN_EVENT, types);
