import { LineTiming } from './line-timing.interface.js';

/** A line at its staff member and start, before its end is known (the buffer is cut by that member's shift). */
export interface LinePlacement extends LineTiming {
  staffId: string;
  startAt: Date;
}
