import { OrderItemType } from '@prisma/client';
import { BookingWithItems } from '../../bookings/interfaces/booking-with-items.interface.js';
import { BonusShareLine } from '../../loyalty/interfaces/bonus-share-line.interface.js';
import { OrderPurchaseLines } from '../../orders/interfaces/order-purchase-lines.interface.js';

const SALE_SERVICE_TYPES: ReadonlySet<OrderItemType> = new Set([
  OrderItemType.SERVICE,
  OrderItemType.BUNDLE,
  OrderItemType.CUSTOM,
]);

/**
 * Lines of a visit or a sale that share the bonus part of its payment (docs/loyalty-stage2-api.md,
 * section 6, «Доля бонусов по строкам»), by the same base as the payment: a visit - its booking
 * items by their price and the sold products of its order; a sale - its service and product lines.
 * Amounts are after all discounts, net of returns. Certificates and abonements never share.
 */
export function bonusShareLines(
  booking: Pick<BookingWithItems, 'items'> | null,
  order: OrderPurchaseLines | null,
): BonusShareLine[] {
  const services: BonusShareLine[] = booking
    ? booking.items.map((item) => ({
        id: item.id,
        amount: item.customPrice ?? item.chargedPrice,
        product: false,
      }))
    : (order?.lines ?? [])
        .filter((line) => SALE_SERVICE_TYPES.has(line.type))
        .map((line) => ({ id: line.orderItemId, amount: line.netTotal, product: false }));
  const products = (order?.lines ?? [])
    .filter((line) => line.type === OrderItemType.PRODUCT)
    .map((line) => ({ id: line.orderItemId, amount: line.netTotal, product: true }));
  return [...services, ...products];
}
