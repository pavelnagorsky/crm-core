import { BonusSpendScope } from '@prisma/client';
import { BonusPaymentUnavailableReason } from '../enums/bonus-payment-unavailable-reason.enum.js';

/** What the payment window shows about bonuses (docs/loyalty-stage2-api.md, section 6). */
export interface BonusPaymentInfo {
  available: boolean;
  reason: BonusPaymentUnavailableReason | null;
  balance: number;
  /** min(balance, the limit of the eligible lines), certificates aside. */
  maxAmount: number;
  maxPaymentPercent: number;
  spendScope: BonusSpendScope;
}
