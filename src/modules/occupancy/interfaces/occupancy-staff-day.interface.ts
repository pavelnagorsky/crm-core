import { Interval } from '../../calendar/interfaces/calendar-types.interface.js';
import { OccupancyDayMetrics } from './occupancy-day-metrics.interface.js';

export interface OccupancyStaffDay extends OccupancyDayMetrics {
  workingIntervals: Interval[];
  busyIntervals: Interval[];
  freeIntervals: Interval[];
}
