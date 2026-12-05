import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { PersonName } from './person-name.interface.js';

/** A manual client change of a certificate or an abonement of the brand. */
export interface ChangeAccountClientCommand {
  brandId: string;
  accountId: string;
  /** A client of the brand (the caller found it), or null to unlink a certificate. */
  client: (PersonName & { id: string }) | null;
  reason: string | null;
  actor: AuditActor;
}
