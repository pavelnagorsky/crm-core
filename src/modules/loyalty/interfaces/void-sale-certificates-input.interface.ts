import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Void of a sale with CERTIFICATE lines: its untouched certificates become VOIDED. */
export interface VoidSaleCertificatesInput {
  orderId: string;
  /** The reason of the sale void. */
  reason: string;
  occurredAt: Date;
  actor: AuditActor;
}
