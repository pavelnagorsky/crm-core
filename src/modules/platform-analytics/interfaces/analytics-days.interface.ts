/** Whole days of the platform time zone. */
export interface AnalyticsDays {
  /** `yyyy-MM-dd`, both included. */
  firstDay: string;
  lastDay: string;
  /** The same as instants; `to` is exclusive. */
  from: Date;
  to: Date;
}
