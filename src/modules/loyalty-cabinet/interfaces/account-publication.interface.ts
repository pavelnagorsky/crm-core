import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';

/**
 * An event of a loyalty account with its audit entry, ready to publish in the transaction of the
 * change (`LoyaltyAccountEventsService`). Build it with `accountPublication`, which keeps the data
 * of the event type.
 */
export interface AccountPublication {
  type: DomainEventType<unknown>;
  data: unknown;
  /** Null where the audit log has no entry for the event. */
  audit: { eventType: AuditEvent; payload: EntityAuditPayload } | null;
}
