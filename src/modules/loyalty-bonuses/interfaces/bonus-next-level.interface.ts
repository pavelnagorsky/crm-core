/** The level above the current one; money with two decimals. */
export interface BonusNextLevel {
  name: string;
  threshold: string;
  /** Left to buy over 12 months, not below 0. */
  remaining: string;
}
