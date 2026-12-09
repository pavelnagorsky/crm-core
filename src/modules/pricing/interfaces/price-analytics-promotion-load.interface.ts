/** How busy the hours of a promotion were before it started and in the period. */
export interface PriceAnalyticsPromotionLoad {
  /** ISO weekdays 1-7 the promotion runs on; every day when it has no weekday limit. */
  weekdays: number[];
  /** First and last minute of the day of its intervals. */
  fromMinute: number;
  toMinute: number;
  /** The 4 weeks before the launch; null without working time in those hours. */
  beforePct: number | null;
  /** The period; null without working time in those hours. */
  afterPct: number | null;
}
