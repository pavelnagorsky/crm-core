import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Early end of a freeze; `endDate` = start - 1 cancels one that has not begun. */
export interface EndAbonementFreezeInput {
  accountId: string;
  freezeId: string;
  endDate: string;
  occurredAt: Date;
  actor: AuditActor;
}
