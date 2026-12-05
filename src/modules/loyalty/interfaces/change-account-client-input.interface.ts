import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Manual link to a client of the brand, or unlink with null (a certificate only: an abonement always has its owner). */
export interface ChangeAccountClientInput {
  accountId: string;
  /** A client of the account brand (the caller checks it), or null to unlink. */
  clientId: string | null;
  reason: string | null;
  occurredAt: Date;
  actor: AuditActor;
}
