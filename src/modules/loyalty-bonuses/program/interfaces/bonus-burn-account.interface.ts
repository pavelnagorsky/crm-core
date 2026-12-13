/** What the burn day of a bonus account is counted from; `lastActivityOn` is `@db.Date`. */
export interface BonusBurnAccount {
  /** Whole bonuses. */
  balance: number;
  lastActivityOn: Date | null;
  createdAt: Date;
}
