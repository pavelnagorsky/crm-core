import { DomainEventMessage } from '../../interfaces/domain-event-message.interface.js';

/** An event the test bus put aside, as the real routing sends it to `<queue>.dead-letter`. */
export interface DeadLetteredDomainEvent {
  queue: string;
  message: DomainEventMessage;
  expectedVersion: number;
}
