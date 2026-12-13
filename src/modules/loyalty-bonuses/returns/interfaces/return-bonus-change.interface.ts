import { Prisma } from '@prisma/client';

/** What a product return would change in its purchase (docs/loyalty-stage2-api.md, section 3). */
export interface ReturnBonusChange {
  /** The visit of a visit order, null for a sale: the purchase is keyed by it. */
  bookingId: string | null;
  orderId: string;
  /** Products taken back, after all discounts. */
  productsAmount: Prisma.Decimal;
  /** Certificates and bonuses given back by the refund of the return. */
  accountRefund: Prisma.Decimal;
  /** Bonuses given back by the refund: they reach the balance before the take-off. */
  bonusRefund: Prisma.Decimal;
}
