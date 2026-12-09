import { OccupancyMetrics } from '../../occupancy/interfaces/occupancy-metrics.interface.js';

/** Occupancy of one local day or hour, placed on the timeline by its start instant. */
export interface OccupancyWindow {
  start: Date;
  metrics: OccupancyMetrics;
}
