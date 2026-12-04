import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { DomainEventAudit } from './domain-event-audit.interface.js';
import { DomainEventSubject } from './domain-event-subject.interface.js';

/** What a module publishes. `data` must survive JSON: dates and decimals as strings. */
export interface DomainEventInput<TData> {
  /** Found from `locationId` when left out; one of the two is needed for the audit entry. */
  brandId?: string | null;
  locationId?: string | null;
  actor: AuditActor;
  subject?: DomainEventSubject | null;
  data: TData;
  audit?: DomainEventAudit | null;
  /** When it happened, now by default. */
  occurredAt?: Date;
}
