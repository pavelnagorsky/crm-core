import { OrderItemType } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { OrderSoldLines } from '../interfaces/order-sold-lines.interface.js';
import { OrderWithItems } from '../interfaces/order-with-items.interface.js';
import { postedReturns } from './order-return-allocation.rules.js';

/** Lines a seller earns from: products, certificates and abonements; the services of a visit are not. */
const SOLD_LINE_TYPES: ReadonlySet<OrderItemType> = new Set([
  OrderItemType.PRODUCT,
  OrderItemType.CERTIFICATE,
  OrderItemType.ABONEMENT,
]);

export function orderSoldLines(order: OrderWithItems): OrderSoldLines {
  return {
    orderId: order.id,
    locationId: order.locationId,
    bookingId: order.bookingId,
    status: order.status,
    lines: order.items
      .filter((item) => SOLD_LINE_TYPES.has(item.type))
      .map((item) => {
        const returned = postedReturns(item);
        return {
          orderItemId: item.id,
          type: item.type,
          status: item.status,
          sellerStaffId: item.sellerStaffId,
          title: item.title,
          quantity: item.quantity,
          lineTotal: item.lineTotal,
          listLineTotal: MoneyUtils.quantize(
            item.quantity.mul(item.listUnitPrice),
          ),
          returnedQuantity: returned.quantity,
          returnedLineTotal: returned.lineTotal,
          occurredAt: item.occurredAt ?? item.confirmedAt ?? order.occurredAt,
        };
      }),
  };
}
