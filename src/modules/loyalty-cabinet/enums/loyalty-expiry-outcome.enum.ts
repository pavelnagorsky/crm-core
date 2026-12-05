/** What the expiry did to an account past its last day. */
export enum LoyaltyExpiryOutcome {
  /** What was left burnt (EXPIRE lines). */
  EXPIRED = 'EXPIRED',
  /** Nothing was left: the account closed without a line. */
  USED = 'USED',
}
