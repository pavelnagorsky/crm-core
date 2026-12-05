import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** A freeze of an abonement: the last day moves later by its days. Days "YYYY-MM-DD" of the account zone. */
export interface FreezeAbonementInput {
  accountId: string;
  startDate: string;
  endDate: string;
  reason: string | null;
  occurredAt: Date;
  actor: AuditActor;
}
