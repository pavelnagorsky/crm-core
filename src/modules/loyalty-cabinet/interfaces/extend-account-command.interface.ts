import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** A later last day of a certificate or a started abonement of the brand. */
export interface ExtendAccountCommand {
  brandId: string;
  /** The account as read before the lock: its zone gives today. */
  account: { id: string; timezone: string };
  /** New last valid day "YYYY-MM-DD". */
  validUntil: string;
  reason: string;
  actor: AuditActor;
}
