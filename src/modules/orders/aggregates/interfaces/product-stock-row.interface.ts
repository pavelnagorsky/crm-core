import { Prisma } from '@prisma/client';

/** A tracked product at a location: what is on hand and when to reorder. */
export interface ProductStockRow {
  productId: string;
  quantity: Prisma.Decimal;
  reorderLevel: Prisma.Decimal;
}
