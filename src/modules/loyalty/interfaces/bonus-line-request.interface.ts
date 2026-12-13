import { LoyaltyEntryKind } from '../enums/loyalty-entry-kind.enum.js';

/**
 * A signed bonus line (docs/loyalty-stage2-api.md, sections 1, 3, 7, 8 and 9): EARN, WELCOME,
 * REFERRAL of a purchase, GRANT and DEDUCT by hand, EXPIRE. A take-off is cut to the balance: the
 * line keeps what it had to take in `requestedAmount`.
 */
export interface BonusLineRequest {
  kind: LoyaltyEntryKind;
  /** Whole bonuses, signed: what should be added or taken. */
  amount: number;
  /** EARN, WELCOME, REFERRAL: the purchase it is for. */
  purchaseId?: string | null;
  /** REFERRAL: the new client whose first visit brought it. */
  referredClientId?: string | null;
  /** GRANT, DEDUCT: the key of the request, unique per account. */
  idempotencyKey?: string | null;
}
