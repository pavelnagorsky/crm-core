import { DomainEventMessage } from './interfaces/domain-event-message.interface.js';

/**
 * The version of the subject right after the operation that published the event. Events of a
 * versioned subject always carry it; a missing one is a bug of the publisher, so the handler fails
 * loudly and the event waits in the dead-letter queue instead of moving a mark by a guess.
 */
export function subjectVersionOf(event: DomainEventMessage): number {
  const version = event.subject?.version;
  if (version === undefined)
    throw new Error(`Domain event ${event.id} (${event.type}) has no subject version`);
  return version;
}
