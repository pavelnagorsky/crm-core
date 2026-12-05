import { InventoryBalance, Prisma, ProductUnit } from '@prisma/client';

/** A missing quantity of a sale received by an adjustment. */
export interface InventoryShortfallReceiptLine {
  balance: InventoryBalance;
  productId: string;
  productName: string;
  productSku: string | null;
  productUnit: ProductUnit;
  quantity: Prisma.Decimal;
}
