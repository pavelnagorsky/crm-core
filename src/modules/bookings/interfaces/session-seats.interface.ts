import { SeatsAvailability } from '../../group-sessions/interfaces/seats-availability.interface.js';
import { SessionWaiting } from '../../group-sessions/interfaces/session-waiting.interface.js';

/** Seats of a session: taken by its bookings, asked for in its waitlist and left for anyone. */
export interface SessionSeats extends SeatsAvailability {
  taken: number;
  waiting: SessionWaiting;
}
