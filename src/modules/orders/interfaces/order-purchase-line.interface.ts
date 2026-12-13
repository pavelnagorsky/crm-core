import { OrderItemType, Prisma } from '@prisma/client';

/** A confirmed line of an order as the bonus purchase reads it: money after all discounts. */
export interface OrderPurchaseLine {
  orderItemId: string;
  type: OrderItemType;
  /** lineTotal minus what posted returns took back. */
  netTotal: Prisma.Decimal;
}
