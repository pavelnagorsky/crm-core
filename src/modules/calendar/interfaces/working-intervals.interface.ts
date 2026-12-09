import { Interval } from './calendar-types.interface.js';

/** Working time after calendar blocks have been subtracted, grouped by staff and local date. */
export type WorkingIntervals = Map<string, Map<string, Interval[]>>;
