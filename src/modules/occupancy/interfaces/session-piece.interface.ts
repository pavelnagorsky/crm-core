import { Interval } from '../../calendar/interfaces/calendar-types.interface.js';

/** The part of a group session on one day. */
export interface SessionPiece {
  interval: Interval;
  seats: number;
  seatsTaken: number;
}
