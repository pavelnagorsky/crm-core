/** The buckets of the period and of the previous one, in the order the charts draw them. */
export interface AnalyticsTimeline {
  starts: Date[];
  end: Date;
  previousStarts: Date[];
  previousEnd: Date;
}
