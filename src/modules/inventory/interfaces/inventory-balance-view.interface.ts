import { Prisma, ProductUnit } from '@prisma/client';

export interface InventoryBalanceView {
  productLocationId: string;
  productId: string;
  name: string;
  sku: string | null;
  barcode: string | null;
  unit: ProductUnit;
  quantityOnHand: Prisma.Decimal;
  averageUnitCost: Prisma.Decimal;
  stockValue: Prisma.Decimal;
  reorderLevel: Prisma.Decimal;
  lowStock: boolean;
  outOfStock: boolean;
  updatedAt: Date | null;
  isForSale: boolean;
  isForInternalUse: boolean;
  soldLast30Days: Prisma.Decimal;
  writtenOffLast30Days: Prisma.Decimal;
  /** Whole days the stock lasts at the outflow of the last 30 days; null with no outflow. */
  daysLeft: number | null;
}
