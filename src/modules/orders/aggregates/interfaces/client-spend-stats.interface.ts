import { Prisma } from '@prisma/client';

/** Money of the client in one currency, with the presentation totals of the client card. */
export interface ClientSpendStats {
  currency: string;
  total: Prisma.Decimal;
  services: Prisma.Decimal;
  products: Prisma.Decimal;
  averageVisit: Prisma.Decimal | null;
  discounts: Prisma.Decimal;
  discountedVisits: number;
  discountedSales: number;
  returns: Prisma.Decimal;
  returnsCount: number;
}
