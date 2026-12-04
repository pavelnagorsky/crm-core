import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** The actor of a fact nobody did by hand: a cron, the end of a term, a provider callback. */
export const SYSTEM_ACTOR: AuditActor = Object.freeze({
  name: 'Система',
  role: AuditActorRole.SYSTEM,
});
