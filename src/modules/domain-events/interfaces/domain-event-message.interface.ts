import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventSubject } from './domain-event-subject.interface.js';

/** An event as a subscriber gets it. Delivered at least once: handlers must not repeat their effect. */
export interface DomainEventMessage<TData = unknown> {
  id: string;
  type: string;
  version: number;
  /** ISO. */
  occurredAt: string;
  brandId: string | null;
  locationId: string | null;
  actor: AuditActor;
  subject: DomainEventSubject | null;
  /** Of a history import: its handlers run on the clock of `occurredAt`. */
  history?: true;
  data: TData;
}
