import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';
import { LOYALTY_SYSTEM_ACTOR_NAME } from '../../loyalty/constants/loyalty.constants.js';

/** Who the daily bonus job acts as: «Автоматически» in the journal and the audit log. */
export const BONUS_SYSTEM_ACTOR: AuditActor = {
  name: LOYALTY_SYSTEM_ACTOR_NAME,
  role: AuditActorRole.SYSTEM,
};
