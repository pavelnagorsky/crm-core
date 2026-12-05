import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** START of an abonement term on a day of the account zone (the first visit or the day after the start deadline). */
export interface StartAbonementInput {
  accountId: string;
  /** First valid day "YYYY-MM-DD". */
  startDay: string;
  occurredAt: Date;
  actor: AuditActor;
}
