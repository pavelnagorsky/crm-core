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

describe('AnalyticsRevenueService', () => {
  it('returns revenue by kind and averages it over completed visits', async () => {
    const bookings = { snapshot: vi.fn().mockResolvedValue(snapshot()) };
    const orders = {
      productSalesSeries: vi
        .fn()
        .mockResolvedValue([{ bucket: new Date(), revenue: money('50') }]),
    };
    const loyalty = {
      loyaltyRevenue: vi.fn().mockResolvedValue(money('70')),
      certificateMovement: vi.fn().mockResolvedValue({ sold: money('60') }),
      abonementMovement: vi.fn().mockResolvedValue({ sold: money('20') }),
    };
    const service = new AnalyticsRevenueService(
      bookings as unknown as BookingsAggregatesService,
      orders as unknown as OrdersAggregatesService,
      loyalty as unknown as LoyaltyFacade,
    );
    const range = {
      locationId: 'location-1',
      from: new Date('2026-10-01T00:00:00Z'),
      to: new Date('2026-10-02T00:00:00Z'),
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
    };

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
});
