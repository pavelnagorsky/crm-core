/**
 * How many times a business used one part of the product on a day. The modules that own the data fill it,
 * the platform admin panel reads it (`usageByDay`), so it belongs to neither.
 */
export interface DailyUsage {
  brandId: string;
  /** `yyyy-MM-dd` in the location time zone; UTC for what belongs to no location. */
  day: string;
  uses: number;
}
