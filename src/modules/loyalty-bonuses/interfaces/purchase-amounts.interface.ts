import { Prisma } from '@prisma/client';

/** The amount columns of a LoyaltyPurchase. */
export interface PurchaseAmounts {
  active: boolean;
  /** Includes prepaidAmount. */
  servicesAmount: Prisma.Decimal;
  prepaidAmount: Prisma.Decimal;
  productsAmount: Prisma.Decimal;
  nonMoneyAmount: Prisma.Decimal;
  spendAmount: Prisma.Decimal;
}
