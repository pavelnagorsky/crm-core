import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Void of a sale with CERTIFICATE or ABONEMENT lines: its untouched accounts become VOIDED. */
export interface VoidSaleAccountsInput {
  orderId: string;
  /** The reason of the sale void. */
  reason: string;
  occurredAt: Date;
  actor: AuditActor;
}
