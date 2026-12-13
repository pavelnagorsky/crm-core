import { LoyaltyPurchaseSource, Prisma } from '@prisma/client';

/** An active purchase as the setup hints read it. */
export interface BonusPreviewRow {
  source: LoyaltyPurchaseSource;
  occurredAt: Date;
  servicesAmount: Prisma.Decimal;
  prepaidAmount: Prisma.Decimal;
  productsAmount: Prisma.Decimal;
  spendAmount: Prisma.Decimal;
}
