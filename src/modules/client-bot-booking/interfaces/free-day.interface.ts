import { OtherDays } from './other-days.interface.js';
import { FreeTime } from './free-time.interface.js';

/** The day that answers a wish, and where to look next. */
export interface FreeDay {
  /** YYYY-MM-DD in the location timezone. */
  date: string;
  /** Those that fit one message. */
  times: FreeTime[];
  /** The day has more of them. */
  hasMore: boolean;
  /** Other days with the same hours free. */
  others: OtherDays;
}
