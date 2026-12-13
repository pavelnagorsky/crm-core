import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';

/**
 * Bonus lines of one purchase on one account by kind: `amount` - net written, `intended` - net of
 * what the lines asked for (a take-off cut to the balance counts in full).
 */
export interface PurchaseBonusTotal {
  accountId: string;
  clientId: string;
  kind: LoyaltyEntryKind;
  referredClientId: string | null;
  amount: number;
  intended: number;
}
