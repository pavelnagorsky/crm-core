/** What one run of the expiry job did with the accounts of one type. */
export interface LoyaltyExpiryResult {
  /** Terms started by the clock (an abonement past its start deadline). */
  started: number;
  /** Accounts whose last day passed with something left, which burnt. */
  expired: number;
  /** Accounts whose last day passed with nothing left: closed without a line. */
  used: number;
  /** Accounts whose client was told the last day is near. */
  notified: number;
}
