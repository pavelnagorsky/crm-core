import { BookingStatus } from '@prisma/client';
import { LocaleService } from '../../shared/i18n/locale.service.js';
import { MoneyUtils } from '../../shared/money/money.utils.js';
import { TrafficSource } from '../booking-traffic/enums/traffic-source.enum.js';
import { BookingsAggregatesService } from '../bookings/aggregates/services/bookings-aggregates.service.js';
import { AggregateSnapshot } from '../bookings/interfaces/aggregate-snapshot.interface.js';
import { LoyaltyFacade } from '../loyalty/loyalty.facade.js';
import { OrdersAggregatesService } from '../orders/aggregates/services/orders-aggregates.service.js';
import { DashboardFacade } from './dashboard.facade.js';
import { DashboardWidgetsRequestDto } from './dto/dashboard-widgets-request.dto.js';
import { DashboardWidgetKey } from './enums/dashboard-widget-key.enum.js';
import { SeriesGranularity } from './enums/series-granularity.enum.js';
import { WidgetKind } from './enums/widget-kind.enum.js';
import { DashboardBucketFactory } from './factories/dashboard-bucket.factory.js';
import { DashboardMetricFactory } from './factories/dashboard-metric.factory.js';
import { DashboardSeriesFactory } from './factories/dashboard-series.factory.js';
import { DashboardWidgetFactory } from './factories/dashboard-widget.factory.js';
import { ResolvedRange } from './interfaces/resolved-range.interface.js';
import { DashboardContextService } from './services/dashboard-context.service.js';
import { DashboardRangeService } from './services/dashboard-range.service.js';

function bookingSnapshot(): AggregateSnapshot {
  return {
    byStatus: new Map([
      [
        BookingStatus.COMPLETED,
        { count: 2, revenue: MoneyUtils.decimal('100.00'), duration: 120 },
      ],
      [
        BookingStatus.CONFIRMED,
        { count: 1, revenue: MoneyUtils.decimal('50.00'), duration: 60 },
      ],
    ]),
    totalCount: 3,
    totalRevenue: MoneyUtils.decimal('150.00'),
    totalDuration: 180,
  };
}

describe('DashboardFacade product revenue', () => {
  const range: ResolvedRange = {
    from: new Date('2026-10-01T00:00:00.000Z'),
    to: new Date('2026-10-02T00:00:00.000Z'),
    previousFrom: new Date('2026-09-30T00:00:00.000Z'),
    previousTo: new Date('2026-10-01T00:00:00.000Z'),
    granularity: SeriesGranularity.DAY,
    timezone: 'UTC',
    currency: 'USD',
    compareWithPrevious: false,
  };
  const rangeService = { resolve: vi.fn().mockResolvedValue(range) };
  const bookings = {
    snapshot: vi.fn().mockResolvedValue(bookingSnapshot()),
    series: vi.fn().mockResolvedValue([]),
    trafficSourceTotals: vi.fn(),
  };
  const orders = {
    productSalesSnapshot: vi.fn().mockResolvedValue({
      revenue: MoneyUtils.decimal('25.00'),
      standaloneOrderCount: 1,
      extraLinkedBookingCount: 1,
    }),
    productSalesSeries: vi.fn().mockResolvedValue([]),
  };
  const loyalty = {
    loyaltyRevenue: vi.fn().mockResolvedValue(MoneyUtils.decimal(0)),
    loyaltyRevenueSeries: vi.fn().mockResolvedValue([]),
    certificateMovement: vi.fn().mockResolvedValue({
      sold: MoneyUtils.decimal(0),
    }),
    abonementMovement: vi
      .fn()
      .mockResolvedValue({ sold: MoneyUtils.decimal(0) }),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    loyalty.loyaltyRevenue.mockResolvedValue(MoneyUtils.decimal(0));
    loyalty.loyaltyRevenueSeries.mockResolvedValue([]);
    loyalty.certificateMovement.mockResolvedValue({
      sold: MoneyUtils.decimal(0),
    });
    loyalty.abonementMovement.mockResolvedValue({
      sold: MoneyUtils.decimal(0),
    });
    rangeService.resolve.mockResolvedValue(range);
    bookings.snapshot.mockResolvedValue(bookingSnapshot());
    orders.productSalesSnapshot.mockResolvedValue({
      revenue: MoneyUtils.decimal('25.00'),
      standaloneOrderCount: 1,
      extraLinkedBookingCount: 1,
    });
  });

  const locale = new LocaleService();
  locale.onModuleInit();

  function service(): DashboardFacade {
    const buckets = new DashboardBucketFactory();
    return new DashboardFacade(
      rangeService as unknown as DashboardRangeService,
      new DashboardContextService(
        bookings as unknown as BookingsAggregatesService,
        orders as unknown as OrdersAggregatesService,
        loyalty as unknown as LoyaltyFacade,
      ),
      new DashboardWidgetFactory(
        new DashboardMetricFactory(),
        new DashboardSeriesFactory(buckets),
        buckets,
        locale,
      ),
    );
  }

  it('adds posted product sales to forecast and actual revenue', async () => {
    const result = await service().getWidgets('location-1', {
      keys: [
        DashboardWidgetKey.REVENUE_TOTAL,
        DashboardWidgetKey.REVENUE_COMPLETED,
      ],
    } as DashboardWidgetsRequestDto);

    expect(result[0].metric?.value).toBe(175);
    expect(result[1].metric?.value).toBe(125);
    expect(bookings.snapshot).toHaveBeenCalledTimes(1);
    expect(bookings.series).toHaveBeenCalledTimes(1);
    expect(orders.productSalesSnapshot).toHaveBeenCalledTimes(1);
    expect(orders.productSalesSeries).toHaveBeenCalledTimes(1);
  });

  describe('certificates (docs/loyalty-stage1-api.md, section 10)', () => {
    it('adds the certificate adjustment to forecast and actual revenue', async () => {
      // 500 sold, 40 paid by certificates, 10 paid back at a void: 450.
      loyalty.loyaltyRevenue.mockResolvedValue(MoneyUtils.decimal('450.00'));

      const result = await service().getWidgets('location-1', {
        keys: [
          DashboardWidgetKey.REVENUE_TOTAL,
          DashboardWidgetKey.REVENUE_COMPLETED,
        ],
      } as DashboardWidgetsRequestDto);

      expect(result[0].metric?.value).toBe(625);
      expect(result[1].metric?.value).toBe(575);
      expect(loyalty.loyaltyRevenue).toHaveBeenCalledWith({
        locationId: 'location-1',
        from: range.from,
        to: range.to,
      });
    });

    it('lowers revenue when more is redeemed than sold in the period', async () => {
      loyalty.loyaltyRevenue.mockResolvedValue(MoneyUtils.decimal('-40.00'));

      const [total] = await service().getWidgets('location-1', {
        keys: [DashboardWidgetKey.REVENUE_TOTAL],
      } as DashboardWidgetsRequestDto);

      expect(total.metric?.value).toBe(135);
    });

    it('compares with the previous period including its certificates', async () => {
      rangeService.resolve.mockResolvedValue({
        ...range,
        compareWithPrevious: true,
      });
      loyalty.loyaltyRevenue
        .mockResolvedValueOnce(MoneyUtils.decimal('100.00'))
        .mockResolvedValueOnce(MoneyUtils.decimal('30.00'));

      const [total] = await service().getWidgets('location-1', {
        keys: [DashboardWidgetKey.REVENUE_TOTAL],
      } as DashboardWidgetsRequestDto);

      expect(total.metric?.value).toBe(275);
      expect(total.metric?.previousValue).toBe(205);
      expect(loyalty.loyaltyRevenue).toHaveBeenLastCalledWith({
        locationId: 'location-1',
        from: range.previousFrom,
        to: range.previousTo,
      });
    });

    it('puts the certificate adjustment into the buckets of the revenue series', async () => {
      loyalty.loyaltyRevenueSeries.mockResolvedValue([
        { bucket: range.from, revenue: MoneyUtils.decimal('460.00') },
      ]);

      const [series] = await service().getWidgets('location-1', {
        keys: [DashboardWidgetKey.REVENUE_SERIES],
      } as DashboardWidgetsRequestDto);

      expect(series.series?.points[0].values.revenue).toBe(460);
      expect(loyalty.loyaltyRevenue).not.toHaveBeenCalled();
    });

    it('adds loyalty revenue to the sale type split and average check', async () => {
      loyalty.loyaltyRevenue.mockResolvedValue(MoneyUtils.decimal('450.00'));
      loyalty.certificateMovement.mockResolvedValue({
        sold: MoneyUtils.decimal('500.00'),
      });

      const [split, ticket] = await service().getWidgets('location-1', {
        keys: [
          DashboardWidgetKey.REVENUE_BY_SALE_TYPE,
          DashboardWidgetKey.AVG_TICKET,
        ],
      } as DashboardWidgetsRequestDto);

      expect(split.breakdown?.total).toBe(575);
      expect(ticket.metric?.value).toBe(287.5);
      expect(loyalty.loyaltyRevenue).toHaveBeenCalledTimes(1);
      expect(loyalty.loyaltyRevenueSeries).not.toHaveBeenCalled();
    });

    it('adds nothing when a staff, service or category filter is set', async () => {
      loyalty.loyaltyRevenue.mockResolvedValue(MoneyUtils.decimal('450.00'));

      const [total] = await service().getWidgets('location-1', {
        keys: [DashboardWidgetKey.REVENUE_TOTAL],
        staffId: 'staff-1',
      } as DashboardWidgetsRequestDto);

      expect(total.metric?.value).toBe(175);
      expect(loyalty.loyaltyRevenue).not.toHaveBeenCalled();
    });
  });

  it('averages total revenue over completed visits only', async () => {
    const [result] = await service().getWidgets('location-1', {
      keys: [DashboardWidgetKey.AVG_TICKET],
    } as DashboardWidgetsRequestDto);

    expect(result.metric?.value).toBe(62.5);
  });

  it('splits actual revenue by sale type with the same total as completed revenue', async () => {
    const [breakdown, completed] = await service().getWidgets('location-1', {
      keys: [
        DashboardWidgetKey.REVENUE_BY_SALE_TYPE,
        DashboardWidgetKey.REVENUE_COMPLETED,
      ],
      topN: 1,
    } as DashboardWidgetsRequestDto);

    expect(breakdown).toMatchObject({
      key: DashboardWidgetKey.REVENUE_BY_SALE_TYPE,
      kind: WidgetKind.BREAKDOWN,
      breakdown: {
        dimension: 'saleType',
        total: completed.metric?.value,
        items: [
          { id: 'SERVICE', label: 'Услуги', value: 100, sharePct: 80 },
          { id: 'PRODUCT', label: 'Товары', value: 25, sharePct: 20 },
          { id: 'CERTIFICATE', label: 'Сертификаты', value: 0, sharePct: 0 },
          { id: 'ABONEMENT', label: 'Абонементы', value: 0, sharePct: 0 },
        ],
      },
      meta: { currency: 'USD' },
    });
    expect(bookings.snapshot).toHaveBeenCalledTimes(1);
    expect(orders.productSalesSnapshot).toHaveBeenCalledTimes(1);
  });

  it.each([
    { serviceRevenue: '0', productRevenue: '0', total: 0, shares: [0, 0] },
    {
      serviceRevenue: '100',
      productRevenue: '0',
      total: 100,
      shares: [100, 0],
    },
    { serviceRevenue: '0', productRevenue: '25', total: 25, shares: [0, 100] },
    {
      serviceRevenue: '0.10',
      productRevenue: '0.20',
      total: 0.3,
      shares: [33.3, 66.7],
    },
  ])(
    'handles revenue split $serviceRevenue / $productRevenue',
    async ({ serviceRevenue, productRevenue, total, shares }) => {
      const snapshot = bookingSnapshot();
      snapshot.byStatus.get(BookingStatus.COMPLETED)!.revenue =
        MoneyUtils.decimal(serviceRevenue);
      bookings.snapshot.mockResolvedValue(snapshot);
      orders.productSalesSnapshot.mockResolvedValue({
        revenue: MoneyUtils.decimal(productRevenue),
        standaloneOrderCount: 1,
        extraLinkedBookingCount: 0,
      });
      rangeService.resolve.mockResolvedValue({
        ...range,
        compareWithPrevious: true,
      });

      const [result] = await service().getWidgets('location-1', {
        keys: [DashboardWidgetKey.REVENUE_BY_SALE_TYPE],
      } as DashboardWidgetsRequestDto);

      expect(result.breakdown?.total).toBe(total);
      expect(result.breakdown?.items.map((item) => item.value)).toEqual([
        Number(serviceRevenue),
        Number(productRevenue),
        0,
        0,
      ]);
      expect(result.breakdown?.items.map((item) => item.sharePct)).toEqual([
        ...shares,
        0,
        0,
      ]);
      expect(result.meta?.previousPeriod).toBeUndefined();
      expect(bookings.snapshot).toHaveBeenCalledTimes(1);
      expect(orders.productSalesSnapshot).toHaveBeenCalledTimes(1);
      expect(bookings.series).not.toHaveBeenCalled();
      expect(orders.productSalesSeries).not.toHaveBeenCalled();
    },
  );

  it('applies the same location, period and filters to both sale types', async () => {
    await service().getWidgets('location-1', {
      keys: [DashboardWidgetKey.REVENUE_BY_SALE_TYPE],
      staffId: 'staff-1',
      catalogItemId: 'item-1',
      categoryId: 'category-1',
    } as DashboardWidgetsRequestDto);

    const expected = {
      locationIds: ['location-1'],
      from: range.from,
      to: range.to,
      staffId: 'staff-1',
      catalogItemId: 'item-1',
      categoryId: 'category-1',
    };
    expect(bookings.snapshot).toHaveBeenCalledWith(expected);
    expect(orders.productSalesSnapshot).toHaveBeenCalledWith(expected);
  });

  it('shows bookings by traffic source made in the period', async () => {
    const row = (source: TrafficSource | null, bookings: number) => ({
      source,
      detail: null,
      bookings,
      channelBookings: 0,
      newClients: 1,
      completedVisits: 0,
      completedRevenue: MoneyUtils.decimal(0),
    });
    bookings.trafficSourceTotals.mockResolvedValue({
      sources: [row(TrafficSource.WALK_IN, 1), row(TrafficSource.TWO_GIS, 3)],
      details: [],
      total: row(null, 4),
    });

    const [widget] = await service().getWidgets('location-1', {
      keys: [DashboardWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE],
    } as DashboardWidgetsRequestDto);

    expect(bookings.trafficSourceTotals).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        locationIds: ['location-1'],
        from: range.from,
        to: range.to,
      }),
    );
    expect(widget).toMatchObject({
      key: DashboardWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE,
      kind: WidgetKind.BREAKDOWN,
      breakdown: {
        dimension: 'trafficSource',
        total: 4,
        items: [
          {
            id: 'TWO_GIS',
            label: '2ГИС',
            value: 3,
            secondaryValue: 1,
            sharePct: 75,
          },
          {
            id: 'WALK_IN',
            label: 'Пришёл сам',
            value: 1,
            secondaryValue: 1,
            sharePct: 25,
          },
        ],
      },
    });
  });
});
