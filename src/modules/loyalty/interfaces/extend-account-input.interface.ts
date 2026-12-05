import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Validity extension of a certificate or a started abonement: the new last day must be later than the current one. */
export interface ExtendAccountInput {
  accountId: string;
  /** New last valid day "YYYY-MM-DD". */
  validUntil: string;
  reason: string;
  occurredAt: Date;
  actor: AuditActor;
}
