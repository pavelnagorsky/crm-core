import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Validity extension: the new last day must be later than the current one. */
export interface ExtendCertificateInput {
  accountId: string;
  /** New last valid day "YYYY-MM-DD". */
  validUntil: string;
  reason: string;
  occurredAt: Date;
  actor: AuditActor;
}
