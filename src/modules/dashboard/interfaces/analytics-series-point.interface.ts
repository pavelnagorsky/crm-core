/** One bucket of a series: the half-open window [from, to) and its value. */
export interface AnalyticsSeriesPoint {
  from: Date;
  to: Date;
  value: number;
}
