import { ProductUnit } from '@prisma/client';

export interface InventoryLowStockSummary {
  count: number;
  first: { name: string; quantity: string; unit: ProductUnit } | null;
}
