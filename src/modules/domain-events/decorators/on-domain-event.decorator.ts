import { applyDecorators, SetMetadata } from '@nestjs/common';
import {
  DOMAIN_EVENT_SKIPS_HISTORY,
  DOMAIN_EVENT_SUBSCRIBER,
  ON_DOMAIN_EVENT,
} from '../constants/domain-events.constants.js';
import { DomainEventType } from '../interfaces/domain-event-type.interface.js';

/**
 * A provider that reacts to domain events. `queue` is its own pg-boss queue: its own retries, and its
 * failures do not hold up other subscribers. `skipsHistory`: a subscriber that tells people something does
 * not get events of a history import, they are old news.
 */
export const DomainEventSubscriber = (
  queue: string,
  { skipsHistory = false }: { skipsHistory?: boolean } = {},
): ClassDecorator =>
  applyDecorators(
    SetMetadata(DOMAIN_EVENT_SUBSCRIBER, queue),
    SetMetadata(DOMAIN_EVENT_SKIPS_HISTORY, skipsHistory),
  );

/** The method handles events of these types; it gets a `DomainEventMessage`. */
export const OnDomainEvent = (
  ...types: DomainEventType<unknown>[]
): MethodDecorator => SetMetadata(ON_DOMAIN_EVENT, types);
