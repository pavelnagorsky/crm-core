import { Interval } from '../../calendar/interfaces/calendar-types.interface.js';
import { OccupancyDayMetrics } from './occupancy-day-metrics.interface.js';

export interface OccupancyStaffDay extends OccupancyDayMetrics {
  /** The shift. A group session may be outside it. */
  workingIntervals: Interval[];
  /** The part of the shift without visits and sessions. */
  freeIntervals: Interval[];
}
