import { AnalyticsTab } from '../enums/analytics-tab.enum.js';

export interface AnalyticsCacheKey {
  tab: AnalyticsTab;
  /** Today in the platform time zone: a new day is a new period. */
  day: string;
  /** What else the numbers depend on: the period, the kind of business. */
  parts: string[];
}
