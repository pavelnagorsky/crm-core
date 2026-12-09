import { Prisma } from '@prisma/client';

export interface InventoryStockCountsRow {
  totalCount: bigint;
  lowStockCount: bigint;
  outOfStockCount: bigint;
  stockValue: Prisma.Decimal;
  deadStockCount: bigint;
}
