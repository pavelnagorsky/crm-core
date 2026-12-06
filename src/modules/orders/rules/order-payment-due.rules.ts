import {
  OrderItemStatus,
  OrderItemType,
  OrderReturnStatus,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { CertificateEligibleBase } from '../../payments/interfaces/certificate-eligible-base.interface.js';
import { OrderDueLine } from '../interfaces/order-due-line.interface.js';
import { OrderDueSource } from '../interfaces/order-due-source.interface.js';
import { LockedOrder } from '../interfaces/locked-order.interface.js';

/**
 * Lines certificates may pay for services (docs/loyalty-stage1-api.md, «На что можно тратить»).
 * CERTIFICATE and ABONEMENT lines are not here: they are paid with money only.
 */
const SERVICE_TYPES: readonly OrderItemType[] = [
  OrderItemType.SERVICE,
  OrderItemType.BUNDLE,
  OrderItemType.CUSTOM,
];

/**
 * Confirmed lines of the given types (all with null) minus their posted returns. Drafts are
 * not sold, reversed lines are gone.
 */
function confirmedNet(
  lines: readonly OrderDueLine[],
  types: readonly OrderItemType[] | null,
): Prisma.Decimal {
  return lines.reduce((sum, line) => {
    if (line.status !== OrderItemStatus.CONFIRMED) return sum;
    if (types && !types.includes(line.type)) return sum;
    const returned = line.returnItems.reduce(
      (total, item) =>
        item.return.status === OrderReturnStatus.POSTED
          ? total.plus(item.lineTotal)
          : total,
      MoneyUtils.decimal(0),
    );
    return sum.plus(line.lineTotal).minus(returned);
  }, MoneyUtils.decimal(0));
}

/** Sold products of an order: confirmed product lines minus posted returns of them. */
export function orderProductsNet(
  order: Pick<OrderDueSource, 'items'>,
): Prisma.Decimal {
  return confirmedNet(order.items, [OrderItemType.PRODUCT]);
}

/**
 * Amount due of an order by its own lines: confirmed lines (products and conducted services)
 * minus posted returns; 0 for a voided order. A sale is due exactly this. A visit is due its
 * booking services plus the products (Bookings computes it), which differs before completion.
 */
export function orderAmountDue(order: OrderDueSource): Prisma.Decimal {
  if (order.status !== OrderStatus.ACTIVE) return MoneyUtils.decimal(0);
  return confirmedNet(order.items, null);
}

/**
 * What certificates may pay in an order: services (for a visit order its booking services,
 * as the amount due; for a sale its service lines) and the products net of returns. 0 for a
 * voided order. CERTIFICATE and ABONEMENT lines are never part of it.
 */
export function certificateEligibleBase(
  order: OrderDueSource,
  visitServicesDue: Prisma.Decimal | null,
): CertificateEligibleBase {
  if (order.status !== OrderStatus.ACTIVE)
    return { services: MoneyUtils.decimal(0), products: MoneyUtils.decimal(0) };
  return {
    services: visitServicesDue ?? confirmedNet(order.items, SERVICE_TYPES),
    products: orderProductsNet(order),
  };
}

/**
 * Amount due of a locked order: services of the visit by its booking plus sold products for a
 * visit order, the order lines for a sale.
 */
export function lockedOrderAmountDue({ order, visit }: LockedOrder): Prisma.Decimal {
  return visit
    ? visit.servicesDue.plus(orderProductsNet(order))
    : orderAmountDue(order);
}

/**
 * The marked part of a product return's refund: what the payment marks brought beyond the
 * amount due after the return, at most the return total. The whole return goes back (every
 * sale is paid); the rest of it is unmarked. Example: prepaid 2000 by card for services, an
 * unmarked product 500 returned - 0 marked, 500 unmarked.
 */
export function returnRefundAmount(
  paid: Prisma.Decimal,
  dueAfterReturn: Prisma.Decimal,
  returnTotal: Prisma.Decimal,
): Prisma.Decimal {
  const overpaid = Prisma.Decimal.max(0, paid.minus(dueAfterReturn));
  return Prisma.Decimal.max(0, Prisma.Decimal.min(overpaid, returnTotal));
}
