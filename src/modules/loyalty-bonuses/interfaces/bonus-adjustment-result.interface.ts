/** What a manual grant or deduction did per client, and how many SMS it queues. */
export interface BonusAdjustmentResult {
  /** `amount` - bonuses added or taken in fact (a deduction takes at most the balance). */
  items: Array<{ clientId: string; amount: number; balance: number }>;
  smsQueued: number;
  /** No SMS service at the location, or no phone. */
  smsSkipped: number;
}
