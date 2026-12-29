import { LoadAmount } from './load-amount.interface.js';
import { OccupancyDayMetrics } from './occupancy-day-metrics.interface.js';
import { OccupancyMetrics } from './occupancy-metrics.interface.js';
import { OccupancyStaffDay } from './occupancy-staff-day.interface.js';

export interface OccupancyCalculationResult {
  summary: OccupancyMetrics;
  /** What `summary` is counted from: amounts of several locations are added up. */
  total: LoadAmount;
  byDay: Record<string, OccupancyDayMetrics>;
  byWeek: Record<string, OccupancyMetrics>;
  byMonth: Record<string, OccupancyMetrics>;
  byHour: Record<string, OccupancyMetrics>;
  byHourOfWeek: Record<string, OccupancyMetrics>;
  byStaff: Record<string, OccupancyMetrics>;
  byStaffWeek: Record<string, Record<string, OccupancyMetrics>>;
  staffDays: Record<string, Record<string, OccupancyStaffDay>>;
}
