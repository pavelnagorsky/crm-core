import { Prisma } from '@prisma/client';

/** Money of the client in one currency. */
export interface ClientMoneyStats {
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
  unpaid: Prisma.Decimal;
  unpaidCount: number;
}
