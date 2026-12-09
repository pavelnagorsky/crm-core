import { OccupancyMetrics } from './occupancy-metrics.interface.js';

export interface OccupancyDayMetrics extends OccupancyMetrics {
  bookingCount: number;
  servicesTotal: number;
}
