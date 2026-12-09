import { SeriesRow } from '../../bookings/interfaces/series-row.interface.js';
import { ClientCohortReport } from '../../bookings/interfaces/client-cohort-report.interface.js';
import { CertificateRevenueSeriesRow } from '../../loyalty/interfaces/certificate-revenue-series-row.interface.js';
import { OccupancyRangeResult } from '../../occupancy/interfaces/occupancy-range-result.interface.js';
import { AnalyticsRevenue } from './analytics-revenue.interface.js';

/** Everything the overview reads for one period. */
export interface AnalyticsPeriodData {
  from: Date;
  to: Date;
  revenue: AnalyticsRevenue;
  completedSeries: SeriesRow[];
  loyaltySeries: CertificateRevenueSeriesRow[];
  occupancy: OccupancyRangeResult;
  cohort: ClientCohortReport;
}
