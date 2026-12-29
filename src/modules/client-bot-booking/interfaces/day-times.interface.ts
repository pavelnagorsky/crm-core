import { FreeTime } from './free-time.interface.js';

/** All free times of one day of a location. */
export interface DayTimes {
  /** YYYY-MM-DD. */
  date: string;
  times: FreeTime[];
}
