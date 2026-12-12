import { BookingStatus } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingsAggregatesService } from '../../bookings/aggregates/services/bookings-aggregates.service.js';
import { AggregateSnapshot } from '../../bookings/interfaces/aggregate-snapshot.interface.js';
import { LoyaltyFacade } from '../../loyalty/loyalty.facade.js';
import { OrdersAggregatesService } from '../../orders/aggregates/services/orders-aggregates.service.js';
import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { AnalyticsRevenueService } from './analytics-revenue.service.js';

const money = (value: string) => MoneyUtils.decimal(value);

function snapshot(): AggregateSnapshot {
  return {
    byStatus: new Map([
      [
        BookingStatus.COMPLETED,
        { count: 2, revenue: money('100'), duration: 120 },
      ],
      [
        BookingStatus.CONFIRMED,
        { count: 1, revenue: money('50'), duration: 60 },
      ],
    ]),
    totalCount: 3,
    totalRevenue: money('150'),
    totalDuration: 180,
  };
}

const range = {
  locationId: 'location-1',
  from: new Date('2026-10-01T00:00:00Z'),
  to: new Date('2026-10-02T00:00:00Z'),
  granularity: SeriesGranularity.DAY,
  timezone: 'UTC',
};

function loyaltyOf(
  adjustment: string,
  certificates: string,
  abonements: string,
) {
  return {
    loyaltyRevenueByType: vi.fn().mockResolvedValue({
      adjustment: money(adjustment),
      certificates: money(certificates),
      abonements: money(abonements),
    }),
  };
}

function serviceOf(bookings: object, orders: object, loyalty: object) {
  return new AnalyticsRevenueService(
    bookings as BookingsAggregatesService,
    orders as OrdersAggregatesService,
    loyalty as LoyaltyFacade,
  );
}

describe('AnalyticsRevenueService', () => {
  it('returns revenue by kind and averages it over completed visits', async () => {
    const bookings = { snapshot: vi.fn().mockResolvedValue(snapshot()) };
    const orders = {
      productSalesSeries: vi
        .fn()
        .mockResolvedValue([{ bucket: new Date(), revenue: money('50') }]),
    };
    // Certificates 60 and abonements 20 sold, 10 paid by certificates.
    const loyalty = loyaltyOf('70', '60', '20');
    const service = serviceOf(bookings, orders, loyalty);

    const result = await service.forRange(range);
    const byKindTotal = result.byKind.reduce(
      (sum, row) => sum.plus(row.revenue),
      money('0'),
    );

    expect(result.total.toFixed(2)).toBe('220.00');
    expect(result.visits).toBe(2);
    expect(result.avgCheck.toFixed(2)).toBe('110.00');
    expect(byKindTotal.toFixed(2)).toBe(result.total.toFixed(2));
    expect(result.byKind.map((row) => row.kind)).toEqual([
      RevenueSaleType.SERVICE,
      RevenueSaleType.PRODUCT,
      RevenueSaleType.CERTIFICATE,
      RevenueSaleType.ABONEMENT,
    ]);
    expect(orders.productSalesSeries).toHaveBeenCalledWith({
      locationIds: ['location-1'],
      from: range.from,
      to: range.to,
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
    });
  });

  it('keeps a certificate voided with the money back out of every row', async () => {
    // A visit for 28.00, an abonement for 450.00, a certificate for 100.00 voided with 100.00 back.
    const completed = { count: 1, revenue: money('28'), duration: 60 };
    const bookings = {
      snapshot: vi.fn().mockResolvedValue({
        byStatus: new Map([[BookingStatus.COMPLETED, completed]]),
        totalCount: 1,
        totalRevenue: money('28'),
        totalDuration: 60,
      }),
    };
    const orders = { productSalesSeries: vi.fn().mockResolvedValue([]) };
    const service = serviceOf(bookings, orders, loyaltyOf('450', '0', '450'));

    const result = await service.forRange(range);

    expect(result.total.toFixed(2)).toBe('478.00');
    expect(result.byKind.map((row) => row.revenue.toFixed(2))).toEqual([
      '28.00',
      '0.00',
      '0.00',
      '450.00',
    ]);
  });
});
