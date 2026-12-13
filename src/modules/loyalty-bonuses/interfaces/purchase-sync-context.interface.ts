import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Who and when a purchase sync runs for: the event that asked for it. */
export interface PurchaseSyncContext {
  brandId: string;
  /** The author of the change: lines and facts of the sync are theirs. */
  actor: AuditActor;
  now: Date;
}
