import { Prisma, ProductUnit } from '@prisma/client';

export interface InventoryCountSheetItem {
  productId: string;
  productLocationId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  quantityOnHand: Prisma.Decimal;
  averageUnitCost: Prisma.Decimal;
  reorderLevel: Prisma.Decimal;
  /** What is short of the minimum stock, never below 0. */
  missingQuantity: Prisma.Decimal;
}
