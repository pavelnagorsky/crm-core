import { AnalyticsPeriod } from '../enums/analytics-period.enum.js';
import { AnalyticsDays } from './analytics-days.interface.js';

export interface AnalyticsRange extends AnalyticsDays {
  period: AnalyticsPeriod;
  /** What the period is compared with; null: all the time has nothing before it. */
  previous: AnalyticsDays | null;
}
