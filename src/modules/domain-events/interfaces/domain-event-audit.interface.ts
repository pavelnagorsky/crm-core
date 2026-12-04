import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditPayload } from '../../audit/interfaces/audit-payload.interface.js';

/** The audit log entry of the event, written in the same transaction; subscribers do not see it. */
export interface DomainEventAudit {
  entityType: AuditEntity;
  entityId: string;
  eventType: AuditEvent;
  actionType: AuditActionType;
  payload: AuditPayload;
}
