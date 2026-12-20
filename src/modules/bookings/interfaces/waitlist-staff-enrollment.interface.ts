import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** Staff book a guest of the waitlist out of turn, from the window of the session. */
export interface WaitlistStaffEnrollment {
  actor: AuditActor;
  /** More people than seats, confirmed. */
  allowOverbook: boolean;
  /** booking.own:write: the session is the caller's own. */
  ownStaffId?: string;
}
