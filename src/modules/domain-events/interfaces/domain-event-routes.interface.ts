import { DomainEventHandler } from './domain-event-handler.type.js';

/** A `@DomainEventSubscriber` provider: its queue and its handlers by event type, in declaration order. */
export interface DomainEventRoutes {
  queue: string;
  handlers: Map<string, DomainEventHandler[]>;
  /** The version of each event type the handlers are written for. */
  versions: Map<string, number>;
  /** Does not get events of a history import. */
  skipsHistory?: boolean;
}
