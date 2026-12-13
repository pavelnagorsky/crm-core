/** A GRANT or DEDUCT line of a request key: who got it, how much and the balance after. */
export interface BonusKeyedEntry {
  clientId: string;
  accountId: string;
  /** Signed whole bonuses. */
  amount: number;
  balanceAfter: number;
}
