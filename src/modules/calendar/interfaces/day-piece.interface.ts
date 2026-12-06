import { Interval } from './calendar-types.interface.js';

/** The part of an instant range that falls on one local date. */
export interface DayPiece {
  date: string;
  interval: Interval;
}
