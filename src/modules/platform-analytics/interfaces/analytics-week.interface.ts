export interface AnalyticsWeek {
  /** The Monday, `yyyy-MM-dd`. */
  weekStart: string;
  /** Ids of the businesses at the end of the week, today for the present one. */
  working: string[];
  started: string[];
  stopped: string[];
}
