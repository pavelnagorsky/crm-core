import { Review } from '@prisma/client';
import { AuditActionType } from '../../audit/enums/audit-action-type.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

export interface ReviewAuditInput {
  actor: AuditActor;
  eventType: AuditEvent;
  actionType: AuditActionType;
  /** Null when the review was just created. */
  before: Review | null;
  /** Null when the review was deleted. */
  after: Review | null;
}
