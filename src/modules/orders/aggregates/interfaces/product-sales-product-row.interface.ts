import { Prisma } from '@prisma/client';

/** One product sold in a range, net of returns. */
export interface ProductSalesProductRow {
  productId: string;
  title: string;
  quantity: Prisma.Decimal;
  revenue: Prisma.Decimal;
  /** Null when some sold line has no cost price. */
  cost: Prisma.Decimal | null;
}
