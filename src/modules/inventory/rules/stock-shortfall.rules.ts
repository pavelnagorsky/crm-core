import { InventoryBalance, Prisma } from '@prisma/client';
import { InventorySaleLine } from '../interfaces/inventory-sale-line.interface.js';
import { InventoryShortfallReceiptLine } from '../interfaces/inventory-shortfall-receipt-line.interface.js';

/** Tracked products whose stock is below what the sale lines take, with the missing quantity. */
export function saleShortfalls(
  lines: readonly InventorySaleLine[],
  balances: ReadonlyMap<string, InventoryBalance>,
): InventoryShortfallReceiptLine[] {
  const needed = new Map<string, { line: InventorySaleLine; quantity: Prisma.Decimal }>();
  for (const line of lines) {
    if (!line.trackInventory) continue;
    const current = needed.get(line.productLocationId);
    const quantity = new Prisma.Decimal(line.quantity);
    needed.set(line.productLocationId, {
      line: current?.line ?? line,
      quantity: current ? current.quantity.plus(quantity) : quantity,
    });
  }
  const shortfalls: InventoryShortfallReceiptLine[] = [];
  for (const [productLocationId, { line, quantity }] of needed) {
    const balance = balances.get(productLocationId)!;
    const missing = quantity.minus(balance.quantityOnHand);
    if (missing.lte(0)) continue;
    shortfalls.push({
      balance,
      productId: line.productId,
      productName: line.productName,
      productSku: line.productSku,
      productUnit: line.productUnit,
      quantity: missing,
    });
  }
  return shortfalls;
}
