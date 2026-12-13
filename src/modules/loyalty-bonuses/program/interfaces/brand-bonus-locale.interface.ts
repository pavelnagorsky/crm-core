/** Zone, currency and active locations the bonus program of a brand counts in. */
export interface BrandBonusLocale {
  /** Zone of the oldest active location: «today», months and level days of the brand. */
  timezone: string;
  /** Currency of the active locations; 1 bonus = 1 unit of it. */
  currency: string;
  /** The active locations use more than one currency. */
  currencyMixed: boolean;
  locationIds: string[];
}
