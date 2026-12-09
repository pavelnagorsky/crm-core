import { Prisma } from '@prisma/client';
import { AnalyticsPeriodData } from './analytics-period-data.interface.js';
import { ResolvedRange } from './resolved-range.interface.js';

export interface AnalyticsOverviewData {
  range: ResolvedRange;
  current: AnalyticsPeriodData;
  /** Absent when the request turned the comparison off. */
  previous?: AnalyticsPeriodData;
  lostRevenue: Prisma.Decimal;
}
