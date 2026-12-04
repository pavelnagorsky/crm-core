import { ProductUnit } from '@prisma/client';

/** A product of an operation that fell to or below its minimum; quantities at the inventory scale. */
export interface StockFellProduct {
  productId: string;
  name: string;
  unit: ProductUnit;
  quantityOnHand: string;
  reorderLevel: string;
}
