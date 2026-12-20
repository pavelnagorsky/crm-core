import { ScheduledSession } from '../../group-sessions/interfaces/scheduled-session.interface.js';

/** A scheduled group session with its seats: one card, whoever comes. */
export interface CalendarSessionView extends ScheduledSession {
  seatsTaken: number;
  /** Guests in the waitlist of a session that has not started. */
  waitlistCount: number;
}
