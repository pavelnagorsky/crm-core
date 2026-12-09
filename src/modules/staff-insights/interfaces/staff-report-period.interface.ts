import { StaffCount } from '../../bookings/interfaces/staff-count.interface.js';
import { OccupancyCalculationResult } from '../../occupancy/interfaces/occupancy-calculation-result.interface.js';

/** What the staff report reads for one period besides the R9 metrics. */
export interface StaffReportPeriod {
  /** Masters' new clients: first visit in the brand fell in the period. */
  newClients: Map<string, number>;
  /** Completed, cancelled and no-show bookings of each master. */
  handled: StaffCount[];
  /** The cancelled and no-show part of them. */
  lost: StaffCount[];
  occupancy: OccupancyCalculationResult;
}
