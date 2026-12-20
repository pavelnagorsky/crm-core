import { StaffTimeConflict } from '../../calendar/interfaces/staff-time-conflict.interface.js';
import { SessionInterval } from './session-interval.interface.js';

export interface GroupSessionChangePreview {
  timezone: string;
  /** Sessions the scope takes. */
  sessions: number;
  /** Of them, on days the new rule does not have. */
  cancelled: number;
  created: number;
  bookings: number;
  seats: number;
  /** Bookings that use a visit of an abonement. */
  abonementBookings: number;
  conflicts: StaffTimeConflict<SessionInterval & { staffId: string }>[];
}
