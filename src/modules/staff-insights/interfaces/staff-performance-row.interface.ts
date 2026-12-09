import { StaffPerformanceMetrics } from './staff-performance-metrics.interface.js';

export interface StaffPerformanceRow {
  staffId: string;
  current: StaffPerformanceMetrics;
  /** The same length right before the period; null without comparison. */
  previous: StaffPerformanceMetrics | null;
}
