/** What `replayDomainEvent` did: the queue it sent to, or null when it fanned out to every subscriber. */
export interface DomainEventReplayResult {
  eventId: string;
  type: string;
  queue: string | null;
}
