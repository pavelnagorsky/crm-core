import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/**
 * «Работает на Klendo» on a booking page or widget: only a platform admin turns it on or off.
 * Anyone else creates it shown and keeps the stored value when saving.
 */
export function lockedShowBranding(
  actor: AuditActor,
  requested: boolean,
  current: boolean | null,
): boolean {
  if (actor.role === AuditActorRole.SUPPORT) return requested;
  return current ?? true;
}
