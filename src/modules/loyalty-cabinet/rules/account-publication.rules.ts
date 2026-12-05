import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { EntityAuditPayload } from '../../audit/interfaces/entity-audit-payload.interface.js';
import { DomainEventType } from '../../domain-events/interfaces/domain-event-type.interface.js';
import { AccountPublication } from '../interfaces/account-publication.interface.js';

/** An event of the type with its data (checked against the type) and the audit entry, if any. */
export function accountPublication<TData>(
  type: DomainEventType<TData>,
  data: TData,
  audit: { eventType: AuditEvent; payload: EntityAuditPayload } | null,
): AccountPublication {
  return { type, data, audit };
}
