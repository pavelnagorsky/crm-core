import { AuditActor } from '../../audit/interfaces/audit-actor.interface.js';

/** How the sessions of a member are booked, from the cabinet or by the system. */
export interface MemberBookingOptions {
  actor: AuditActor;
  allowOverbook: boolean;
  notifyClient: boolean;
  /** With booking.own:write only: the staff member of every session. */
  ownStaffId?: string;
}
