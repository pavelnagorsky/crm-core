import { HoursDay } from './hours-day.interface.js';

/**
 * The location hours on one date: `day` null - no hours; `closed` - special hours close the location that day, for
 * everyone. A weekday missing from the usual week only means resources do not work.
 */
export interface LocationHoursDate {
  /** YYYY-MM-DD. */
  date: string;
  day: HoursDay | null;
  closed: boolean;
}
