import { BonusSpendScope, Prisma } from '@prisma/client';
import { PaymentMethod } from '../enums/payment-method.enum.js';

/** One money movement of an operation by one method. */
export interface PaymentPart {
  method: PaymentMethod;
  amount: Prisma.Decimal;
  /** The loyalty account of a CERTIFICATE or BONUS part; absent for cash and card. */
  accountId?: string | null;
  /** A BONUS payment part: the program scope at payment time (docs/loyalty-stage2-api.md, section 6). */
  bonusSpendScope?: BonusSpendScope | null;
}
