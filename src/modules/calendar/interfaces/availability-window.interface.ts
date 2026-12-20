import { WorkShift } from '../../staff/interfaces/work-shift.interface.js';
import { Interval } from './calendar-types.interface.js';

/**
 * Everything the slot engine needs for a range, read once: shifts, the time visits and group
 * sessions take and calendar blocks, per staff member and local date, in minutes from local midnight.
 */
export interface AvailabilityWindow {
  /** Dates (YYYY-MM-DD) of the range on which some of the staff work, sorted. */
  dates: string[];
  shifts: Map<string, Map<string, WorkShift>>;
  /** Time taken by visits (active booking items). */
  bookings: Map<string, Map<string, Interval[]>>;
  /** Time taken by group sessions the staff member leads. */
  sessions: Map<string, Map<string, Interval[]>>;
  /** Time taken by calendar blocks; a block without a staff member reaches everyone. */
  blocks: Map<string, Map<string, Interval[]>>;
}
