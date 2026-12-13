import { Prisma } from '@prisma/client';
import { BonusRedeemContext } from './bonus-redeem-context.interface.js';

/** A payment part with a loyalty account to check before it is written. */
export interface RedeemCheck {
  /** Brand of the order. */
  brandId: string;
  /** Location of the order. */
  locationId: string;
  /** occurredAt of the payment; each type takes its own day of it. */
  occurredAt: Date;
  amount: Prisma.Decimal;
  /** A bonus payment: the program, the client and the eligible lines; required for BONUS. */
  bonus?: BonusRedeemContext;
}
