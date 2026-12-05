import { DomainEventMessage } from './domain-event-message.interface.js';

/** One `@OnDomainEvent` method bound to its provider. */
export type DomainEventHandler = (
  message: DomainEventMessage,
) => Promise<unknown>;
