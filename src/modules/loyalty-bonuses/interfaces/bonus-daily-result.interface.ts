/** What one run of the daily bonus job did, summed over brands. */
export interface BonusDailyResult {
  expired: number;
  reviewed: number;
  expiringTold: number;
  levelExpiringTold: number;
}
