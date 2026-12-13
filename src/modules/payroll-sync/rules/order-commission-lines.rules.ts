import {
  EarningChangeReason,
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  Prisma,
  StaffEarningType,
} from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { OrderSoldLines } from '../../orders/interfaces/order-sold-lines.interface.js';
import { ORDER_ITEM_LINE_PREFIX } from '../../payroll/constants/payroll-sync.constants.js';
import { CommissionSourceLine } from '../../payroll/earnings/interfaces/commission-source-line.interface.js';

const ZERO = new Prisma.Decimal(0);

/**
 * The lines of an order its sellers earn from, as they are now: a confirmed line of an order
 * that is not voided earns on the day it was sold; returns and refunds take back their share.
 * `refunded`: money given back for a sold certificate or abonement, by order item id;
 * `bonusParts`: the share of a product line in the bonus part of the payment, by order item id.
 */
export function orderCommissionLines(
  order: OrderSoldLines,
  timezone: string,
  refunded: ReadonlyMap<string, Prisma.Decimal> = new Map(),
  bonusParts: ReadonlyMap<string, Prisma.Decimal> = new Map(),
): CommissionSourceLine[] {
  return order.lines.map((line) => {
    const active =
      order.status === OrderStatus.ACTIVE &&
      line.status === OrderItemStatus.CONFIRMED;
    const common = {
      lineKey: `${ORDER_ITEM_LINE_PREFIX}${line.orderItemId}`,
      staffId: line.sellerStaffId,
      active,
      originalOn: TimeUtils.dateOnly(
        TimeUtils.zonedDateStr(line.occurredAt, timezone),
      ),
      description: line.title,
      refs: {
        bookingId: order.bookingId,
        orderId: order.orderId,
        orderItemId: line.orderItemId,
      },
    };
    if (line.type === OrderItemType.PRODUCT)
      return {
        ...common,
        type: StaffEarningType.PRODUCT_COMMISSION,
        correctionReason: active
          ? EarningChangeReason.PRODUCT_RETURNED
          : EarningChangeReason.SALE_VOIDED,
        lineTotal: line.lineTotal,
        listLineTotal: line.listLineTotal,
        quantity: line.quantity,
        returnedQuantity: line.returnedQuantity,
        returnedLineTotal: line.returnedLineTotal,
        bonusPart: bonusParts.get(line.orderItemId),
      };
    return {
      ...common,
      type: StaffEarningType.LOYALTY_SALE_COMMISSION,
      correctionReason: active
        ? EarningChangeReason.LOYALTY_REFUNDED
        : EarningChangeReason.SALE_VOIDED,
      price: line.lineTotal,
      refundedAmount: refunded.get(line.orderItemId) ?? ZERO,
    };
  });
}
