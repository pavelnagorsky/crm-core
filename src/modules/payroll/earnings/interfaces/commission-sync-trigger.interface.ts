import { AuditActor } from '../../../audit/interfaces/audit-actor.interface.js';

/** The event a sync runs for: the key of its rows and the day a correction of a closed day goes to. */
export interface CommissionSyncTrigger {
  eventId: string;
  occurredAt: Date;
  actor: AuditActor;
  /** The manager's note for the master, from the change; goes on corrections only. */
  note: string | null;
}
