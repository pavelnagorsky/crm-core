export interface AnalyticsChange {
  current: number;
  /** Null: nothing to compare with. */
  previous: number | null;
}
