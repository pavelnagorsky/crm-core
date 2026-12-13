import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';

/**
 * A signed bonus line a purchase needs (EARN, WELCOME, REFERRAL). A take-off is cut to the balance
 * (docs/loyalty-stage2-api.md, section 1): the line keeps what it had to take in `requestedAmount`.
 */
export interface BonusLineRequest {
  kind: LoyaltyEntryKind;
  /** Whole bonuses, signed: what should be added or taken. */
  amount: number;
  purchaseId: string;
  /** REFERRAL: the new client whose first visit brought it. */
  referredClientId?: string | null;
}
