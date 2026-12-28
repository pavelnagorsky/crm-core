import { FreeTime } from './free-time.interface.js';

export interface FreeDay {
  /** YYYY-MM-DD in the location timezone. */
  date: string;
  times: FreeTime[];
}
