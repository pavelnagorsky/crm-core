import { MemberSessionBooking } from './member-session-booking.interface.js';
import { SkippedSession } from './skipped-session.interface.js';

/** What became of the sessions of a series for one member. */
export interface SeriesEnrollment {
  booked: MemberSessionBooking[];
  skipped: SkippedSession[];
}
