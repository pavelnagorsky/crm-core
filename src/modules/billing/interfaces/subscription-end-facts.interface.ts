/** What tells a client who left from a client who still has access. */
export interface SubscriptionEndFacts {
  timezone: string;
  accessEndsAt: Date;
  paidUntil: Date | null;
  moneyPaidUntil: Date | null;
}
