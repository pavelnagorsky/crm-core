import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** A recount of the levels of a brand after a program save. */
export interface BonusLevelRecountInput {
  brandId: string;
  /** LEVEL_UP for the raised clients (not on a switch-on). */
  notify: boolean;
  actor: AuditActor;
  now: Date;
}
