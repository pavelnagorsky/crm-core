/** Money of a plan went back: up to when the rest of it pays; null: nothing is left. */
export interface RefundMoneyStep {
  at: Date;
  moneyPaidUntil: Date | null;
}
