import { ResolvedRange } from '../../dashboard/interfaces/resolved-range.interface.js';
import { StaffServiceRevenue } from '../../bookings/interfaces/staff-service-revenue.interface.js';
import { ProductSalesStaffRow } from '../../orders/aggregates/interfaces/product-sales-staff-row.interface.js';
import { ReviewStaffSummary } from '../../reviews/interfaces/review-staff-summary.interface.js';
import { StaffPerformance } from './staff-performance.interface.js';
import { StaffReportPeriod } from './staff-report-period.interface.js';

export interface StaffReportData {
  range: ResolvedRange;
  performance: StaffPerformance;
  current: StaffReportPeriod;
  previous?: StaffReportPeriod;
  /** Services of the current period per master. */
  services: StaffServiceRevenue[];
  products: ProductSalesStaffRow[];
  /** Name by id for every master of the location. */
  names: Map<string, string>;
  /** All-time ratings. */
  ratings: Map<string, ReviewStaffSummary>;
}
