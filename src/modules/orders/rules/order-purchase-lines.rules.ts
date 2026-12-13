import { OrderItemStatus } from '@prisma/client';
import { OrderPurchaseLines } from '../interfaces/order-purchase-lines.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { postedReturns } from './order-return-allocation.rules.js';

/** The confirmed lines of an order, net of posted returns; drafts and reversed lines are not bought. */
export function orderPurchaseLines(order: OrderWithItems): OrderPurchaseLines {
  return {
    orderId: order.id,
    locationId: order.locationId,
    bookingId: order.bookingId,
    clientId: order.clientId,
    status: order.status,
    occurredAt: order.occurredAt,
    lines: order.items
      .filter((item) => item.status === OrderItemStatus.CONFIRMED)
      .map((item) => ({
        orderItemId: item.id,
        type: item.type,
        netTotal: item.lineTotal.minus(postedReturns(item).lineTotal),
      })),
  };
}
