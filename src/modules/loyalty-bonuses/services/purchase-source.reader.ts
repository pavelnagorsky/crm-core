import { Injectable } from '@nestjs/common';
import {
  BookingStatus,
  LoyaltyPurchaseSource,
  OrderItemType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingsFacade } from '../../bookings/bookings.facade.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersFacade } from '../../orders/orders.facade.js';
import { OrderPurchaseLine } from '../../orders/interfaces/order-purchase-line.interface.js';
import { PaymentsFacade } from '../../payments/payments.facade.js';
import { PurchaseSource } from '../interfaces/purchase-source.interface.js';

type Tx = Prisma.TransactionClient;

const SERVICE_TYPES: ReadonlySet<OrderItemType> = new Set([
  OrderItemType.SERVICE,
  OrderItemType.BUNDLE,
  OrderItemType.CUSTOM,
]);

const PREPAID_TYPES: ReadonlySet<OrderItemType> = new Set([
  OrderItemType.CERTIFICATE,
  OrderItemType.ABONEMENT,
]);

/**
 * A visit or a sale as it is now, read for its purchase (docs/loyalty-stage2-api.md, section 3)
 * through the facades of their modules: lines of the order after all discounts, net of returns
 * and money refunds; certificate and bonus payments net of refunds. Cash and card are never read
 * on their own. Used by the purchase backfill now and by the purchase sync of step 2.
 */
@Injectable()
export class PurchaseSourceReader {
  constructor(
    private readonly bookings: BookingsFacade,
    private readonly orders: OrdersFacade,
    private readonly payments: PaymentsFacade,
    private readonly loyalty: LoyaltyFacade,
  ) {}

  /** The visit with the lines of its order; null for an unknown booking. */
  async readVisit(tx: Tx, bookingId: string): Promise<PurchaseSource | null> {
    const booking = await this.bookings.findIncludingDeleted(tx, bookingId);
    if (!booking) return null;
    const order = await this.orders.purchaseLines(tx, { bookingId });
    const lines = order?.lines ?? [];
    return {
      source: LoyaltyPurchaseSource.BOOKING,
      bookingId,
      orderId: null,
      clientId: booking.clientId,
      locationId: booking.locationId,
      occurredAt: booking.startAt,
      live: booking.status === BookingStatus.COMPLETED && !booking.deletedAt,
      services: sum(lines, SERVICE_TYPES),
      prepaid: await this.prepaid(tx, lines),
      products: sum(lines, new Set([OrderItemType.PRODUCT])),
      nonMoney: order
        ? await this.nonMoney(tx, order.orderId)
        : MoneyUtils.decimal(0),
    };
  }

  /** The sale (an order without a visit); null for an unknown order or a visit order. */
  async readSale(tx: Tx, orderId: string): Promise<PurchaseSource | null> {
    const order = await this.orders.purchaseLines(tx, { orderId });
    if (!order || order.bookingId) return null;
    return {
      source: LoyaltyPurchaseSource.ORDER,
      bookingId: null,
      orderId,
      clientId: order.clientId,
      locationId: order.locationId,
      occurredAt: order.occurredAt,
      live: order.status === OrderStatus.ACTIVE && order.lines.length > 0,
      services: sum(order.lines, SERVICE_TYPES),
      prepaid: await this.prepaid(tx, order.lines),
      products: sum(order.lines, new Set([OrderItemType.PRODUCT])),
      nonMoney: await this.nonMoney(tx, orderId),
    };
  }

  /** Certificates and abonements net of the money given back for them. */
  private async prepaid(
    tx: Tx,
    lines: readonly OrderPurchaseLine[],
  ): Promise<Prisma.Decimal> {
    const prepaid = lines.filter((line) => PREPAID_TYPES.has(line.type));
    if (!prepaid.length) return MoneyUtils.decimal(0);
    const refunded = await this.loyalty.refundedByOrderItems(
      prepaid.map((line) => line.orderItemId),
      tx,
    );
    return prepaid.reduce((total, line) => {
      const net = line.netTotal.minus(refunded.get(line.orderItemId) ?? 0);
      return total.plus(Prisma.Decimal.max(net, 0));
    }, MoneyUtils.decimal(0));
  }

  /** Certificate and bonus payments of the order, net of refunds. */
  private async nonMoney(tx: Tx, orderId: string): Promise<Prisma.Decimal> {
    const totals = (await this.payments.totalsByOrders([orderId], tx)).get(orderId);
    return totals
      ? Prisma.Decimal.max(
          totals.paidAmount.minus(totals.cashAmount).minus(totals.cardAmount),
          0,
        )
      : MoneyUtils.decimal(0);
  }
}

function sum(
  lines: readonly OrderPurchaseLine[],
  types: ReadonlySet<OrderItemType>,
): Prisma.Decimal {
  return lines
    .filter((line) => types.has(line.type))
    .reduce((total, line) => total.plus(line.netTotal), MoneyUtils.decimal(0));
}
