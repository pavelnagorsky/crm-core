import { Prisma } from '@prisma/client';

/** A part of a sold order line going back to stock (a product return). */
export interface InventoryReverseLine {
  orderItemId: string;
  quantity: Prisma.Decimal;
  /** The return line the movement belongs to. */
  orderReturnItemId: string;
}
