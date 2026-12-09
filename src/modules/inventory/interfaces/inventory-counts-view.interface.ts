import { Prisma } from '@prisma/client';

export interface InventoryCountsView {
  totalCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  stockValue: Prisma.Decimal;
  deadStockCount: number;
}
