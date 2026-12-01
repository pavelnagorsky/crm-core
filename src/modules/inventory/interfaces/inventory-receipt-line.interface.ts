import { ProductUnit } from '@prisma/client';

/** A product just connected to the location. A null quantity has nothing to receive. */
export interface InventoryReceiptLine {
  id: string;
  productLocationId: string;
  name: string;
  sku: string | null;
  unit: ProductUnit;
  quantity: string | null;
  unitCost: string | null;
}
