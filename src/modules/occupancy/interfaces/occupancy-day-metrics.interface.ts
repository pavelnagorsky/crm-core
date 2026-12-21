import { OccupancyMetrics } from './occupancy-metrics.interface.js';

export interface OccupancyDayMetrics extends OccupancyMetrics {
  bookingCount: number;
  servicesTotal: number;
  /** Group sessions that start this day, with their seats; overbooked seats count. */
  sessionCount: number;
  /** Their minutes inside `capacityMinutes`. */
  sessionMinutes: number;
  seats: number;
  seatsTaken: number;
}
