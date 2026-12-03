import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Manual void of a certificate: VOID of the whole balance. */
export interface VoidCertificateInput {
  accountId: string;
  reason: string;
  occurredAt: Date;
  /** Where the administrator works; null when not tied to a location. */
  locationId: string | null;
  actor: AuditActor;
}
