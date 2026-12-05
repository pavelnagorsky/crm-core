import {
  BookingStatus,
  EarningChangeReason,
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  Prisma,
  StaffEarningType,
} from '@prisma/client';
import { booking } from '../../bookings/testing/factories/booking.factory.js';
import { OrderSoldLines } from '../../orders/interfaces/order-sold-lines.interface.js';
import { orderCommissionLines } from './order-commission-lines.rules.js';
import { visitCommissionLines } from './visit-commission-lines.rules.js';

const d = (value: string) => new Prisma.Decimal(value);

function sale(
  status: OrderStatus = OrderStatus.ACTIVE,
  itemStatus: OrderItemStatus = OrderItemStatus.CONFIRMED,
): OrderSoldLines {
  const line = {
    status: itemStatus,
    sellerStaffId: 'anna',
    quantity: d('2'),
    lineTotal: d('40.00'),
    listLineTotal: d('50.00'),
    returnedQuantity: d('1'),
    returnedLineTotal: d('20.00'),
    // 23:30 UTC on 30 November is 1 December in Minsk.
    occurredAt: new Date('2026-11-30T23:30:00.000Z'),
  };
  return {
    orderId: 'order-1',
    locationId: 'location-1',
    bookingId: null,
    status,
    lines: [
      { ...line, orderItemId: 'product-1', type: OrderItemType.PRODUCT, title: 'Шампунь' },
      {
        ...line,
        orderItemId: 'certificate-1',
        type: OrderItemType.CERTIFICATE,
        title: 'Сертификат',
      },
    ],
  };
}

describe('visitCommissionLines', () => {
  it('a completed visit earns on its location day', () => {
    const visit = booking({
      status: BookingStatus.COMPLETED,
      startAt: new Date('2026-11-30T22:30:00.000Z'),
    });
    const [line] = visitCommissionLines(visit, 'Europe/Minsk', 'order-1');
    expect(line).toMatchObject({
      lineKey: `booking-item:${visit.items[0].id}`,
      type: StaffEarningType.SERVICE_COMMISSION,
      staffId: visit.items[0].staffId,
      active: true,
      originalOn: new Date('2026-12-01T00:00:00.000Z'),
      correctionReason: EarningChangeReason.VISIT_EDITED,
      refs: { bookingId: visit.id, bookingItemId: visit.items[0].id, orderId: 'order-1' },
    });
  });

  it.each([
    [BookingStatus.CANCELLED, null, EarningChangeReason.VISIT_CANCELLED],
    [BookingStatus.CONFIRMED, null, EarningChangeReason.VISIT_REOPENED],
    [BookingStatus.NO_SHOW, null, EarningChangeReason.VISIT_REOPENED],
    [BookingStatus.COMPLETED, new Date(), EarningChangeReason.VISIT_DELETED],
  ])('a %s visit (deleted %s) earns nothing, the reason is %s', (status, deletedAt, reason) => {
    const [line] = visitCommissionLines(booking({ status, deletedAt }), 'UTC', null);
    expect(line.active).toBe(false);
    expect(line.correctionReason).toBe(reason);
  });
});

describe('orderCommissionLines', () => {
  it('a confirmed line of an active order earns on the location day of the sale', () => {
    const [product, certificate] = orderCommissionLines(sale(), 'Europe/Minsk');
    expect(product).toMatchObject({
      lineKey: 'order-item:product-1',
      type: StaffEarningType.PRODUCT_COMMISSION,
      staffId: 'anna',
      active: true,
      originalOn: new Date('2026-12-01T00:00:00.000Z'),
      correctionReason: EarningChangeReason.PRODUCT_RETURNED,
      returnedQuantity: d('1'),
      returnedLineTotal: d('20.00'),
      refs: { bookingId: null, orderId: 'order-1', orderItemId: 'product-1' },
    });
    expect(certificate).toMatchObject({
      lineKey: 'order-item:certificate-1',
      type: StaffEarningType.LOYALTY_SALE_COMMISSION,
      active: true,
      price: d('40.00'),
      correctionReason: EarningChangeReason.LOYALTY_REFUNDED,
    });
    expect(certificate.refundedAmount?.toFixed(2)).toBe('0.00');
  });

  it('takes the refunded money of a certificate or abonement when it is given', () => {
    const [, certificate] = orderCommissionLines(
      sale(),
      'UTC',
      new Map([['certificate-1', d('15.00')]]),
    );
    expect(certificate.refundedAmount?.toFixed(2)).toBe('15.00');
  });

  it('a voided order or a line not confirmed earns nothing', () => {
    for (const order of [
      sale(OrderStatus.VOIDED),
      sale(OrderStatus.ACTIVE, OrderItemStatus.DRAFT),
      sale(OrderStatus.ACTIVE, OrderItemStatus.REVERSED),
    ])
      for (const line of orderCommissionLines(order, 'UTC')) {
        expect(line.active).toBe(false);
        expect(line.correctionReason).toBe(EarningChangeReason.SALE_VOIDED);
      }
  });
});
