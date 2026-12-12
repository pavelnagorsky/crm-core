import { Prisma } from '@prisma/client';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { ClientsService } from '../../services/clients.service.js';
import { ClientListService } from '../../services/client-list.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientCohortAggregatesService } from '../../../bookings/aggregates/services/client-cohort-aggregates.service.js';
import { ClientRevenueAggregatesService } from '../../../bookings/aggregates/services/client-revenue-aggregates.service.js';
import { ClientRecencyBucket } from '../../../bookings/enums/client-recency-bucket.enum.js';
import { ClientCohortBucket } from '../../../bookings/interfaces/client-cohort-bucket.interface.js';
import { ClientCohortSummary } from '../../../bookings/interfaces/client-cohort-summary.interface.js';
import { ClientRecencyRow } from '../../../bookings/interfaces/client-recency-row.interface.js';
import { WidgetDto } from '../../../dashboard/dto/widget.dto.js';
import { MetricGrowth } from '../../../dashboard/enums/metric-growth.enum.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { WidgetKind } from '../../../dashboard/enums/widget-kind.enum.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { DashboardMetricFactory } from '../../../dashboard/factories/dashboard-metric.factory.js';
import { ResolvedBrandRange } from '../../../dashboard/interfaces/resolved-brand-range.interface.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { OrdersAggregatesService } from '../../../orders/aggregates/services/orders-aggregates.service.js';
import { ClientsAnalyticsRequestDto } from '../dto/clients-analytics-request.dto.js';
import { ClientsAnalyticsWidgetKey } from '../enums/clients-analytics-widget-key.enum.js';
import { ClientsAnalyticsService } from './clients-analytics.service.js';

function summary(
  overrides: Partial<ClientCohortSummary> = {},
): ClientCohortSummary {
  return {
    newVisits: 0,
    returningVisits: 0,
    activeClients: 0,
    revenue: MoneyUtils.decimal(0),
    ...overrides,
  };
}

function bucket(
  isoDay: string,
  overrides: Partial<ClientCohortBucket> = {},
): ClientCohortBucket {
  return {
    bucket: new Date(`${isoDay}T00:00:00.000Z`),
    newVisits: 0,
    returningVisits: 0,
    activeClients: 0,
    revenue: MoneyUtils.decimal(0),
    ...overrides,
  };
}

function revenueTotals(activeClients: number, revenue: string) {
  return { activeClients, revenue: MoneyUtils.decimal(revenue) };
}

function orderRevenue(
  activeClients: number,
  revenue: string,
  sharedClients = 0,
) {
  return {
    activeClients,
    revenue: MoneyUtils.decimal(revenue),
    sharedClients,
  };
}

function recency(
  bucketKey: ClientRecencyBucket,
  clients: number,
  visits: number,
  revenue: string,
): ClientRecencyRow {
  return {
    bucket: bucketKey,
    clients,
    visits,
    revenue: new Prisma.Decimal(revenue),
  };
}

describe('ClientsAnalyticsService', () => {
  const aggregates = {
    clientCohort: vi.fn(),
    clientRecency: vi.fn(),
    clientRevenue: vi.fn(),
    clientRevenueSeries: vi.fn(),
  };
  const ordersAggregates = {
    clientRevenue: vi.fn(),
    clientRevenueSeries: vi.fn(),
  };
  const rangeService = { resolveForBrand: vi.fn() };
  const bucketService = new DashboardBucketFactory();
  const clients = { countAcquiredBySource: vi.fn() };
  const clientList = { segmentCounts: vi.fn() };
  const locale = new LocaleService();
  locale.onModuleInit();

  let range: ResolvedBrandRange;
  let service: ClientsAnalyticsService;

  beforeEach(() => {
    vi.clearAllMocks();
    range = {
      from: new Date('2026-09-01T00:00:00.000Z'),
      to: new Date('2026-09-04T00:00:00.000Z'),
      previousFrom: new Date('2026-08-29T00:00:00.000Z'),
      previousTo: new Date('2026-09-01T00:00:00.000Z'),
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
      currency: 'USD',
      compareWithPrevious: true,
      dataSince: new Date('2020-01-01T00:00:00.000Z'),
      previousHasData: true,
      locationIds: ['location-1'],
    };
    rangeService.resolveForBrand.mockResolvedValue(range);
    aggregates.clientCohort.mockResolvedValue({
      summary: summary(),
      series: [],
    });
    aggregates.clientRecency.mockResolvedValue([]);
    clientList.segmentCounts.mockResolvedValue({ sleeping: 0 });
    aggregates.clientRevenue.mockResolvedValue(revenueTotals(0, '0'));
    aggregates.clientRevenueSeries.mockResolvedValue([]);
    ordersAggregates.clientRevenue.mockResolvedValue(orderRevenue(0, '0'));
    ordersAggregates.clientRevenueSeries.mockResolvedValue([]);
    service = new ClientsAnalyticsService(
      aggregates as unknown as ClientCohortAggregatesService,
      aggregates as unknown as ClientRevenueAggregatesService,
      ordersAggregates as unknown as OrdersAggregatesService,
      rangeService as unknown as DashboardRangeService,
      new DashboardMetricFactory(),
      bucketService,
      clients as unknown as ClientsService,
      clientList as unknown as ClientListService,
      locale,
    );
  });

  async function widgets(
    keys: ClientsAnalyticsWidgetKey[],
  ): Promise<WidgetDto[]> {
    return service.getWidgets('biz', { keys } as ClientsAnalyticsRequestDto);
  }

  it('counts first completed visits and fills empty spark buckets with zeros', async () => {
    aggregates.clientCohort
      .mockResolvedValueOnce({
        summary: summary({ newVisits: 5 }),
        series: [bucket('2026-09-02', { newVisits: 2 })],
      })
      .mockResolvedValueOnce({
        summary: summary({ newVisits: 2 }),
        series: [],
      });

    const [widget] = await widgets([ClientsAnalyticsWidgetKey.NEW_CLIENTS]);

    expect(widget.kind).toBe(WidgetKind.METRIC);
    expect(widget.metric).toMatchObject({
      value: 5,
      previousValue: 2,
      deltaAbs: 3,
      deltaPct: 150,
      unit: MetricUnit.COUNT,
      growth: MetricGrowth.UP,
      higherIsBetter: true,
      spark: [0, 2, 0],
    });
    expect(widget.meta?.currency).toBeUndefined();
    expect(widget.meta?.period).toEqual({
      from: range.from.toISOString(),
      to: range.to.toISOString(),
    });
  });

  it('reports the returning-visit share and a stable new/returning series', async () => {
    aggregates.clientCohort
      .mockResolvedValueOnce({
        summary: summary({ newVisits: 2, returningVisits: 1 }),
        series: [bucket('2026-09-01', { newVisits: 2, returningVisits: 1 })],
      })
      .mockResolvedValueOnce({
        summary: summary({ newVisits: 1, returningVisits: 1 }),
        series: [bucket('2026-08-29', { newVisits: 1, returningVisits: 1 })],
      });

    const [widget] = await widgets([
      ClientsAnalyticsWidgetKey.REPEAT_VISIT_SHARE,
    ]);

    expect(widget.kind).toBe(WidgetKind.SERIES);
    expect(widget.metric).toMatchObject({
      value: 33.3,
      previousValue: 50,
      unit: MetricUnit.PERCENT,
      higherIsBetter: true,
    });
    expect(widget.series?.points).toEqual([
      { t: '2026-09-01T00:00:00.000Z', values: { new: 2, returning: 1 } },
      { t: '2026-09-02T00:00:00.000Z', values: { new: 0, returning: 0 } },
      { t: '2026-09-03T00:00:00.000Z', values: { new: 0, returning: 0 } },
    ]);
    expect(widget.series?.comparisonPoints?.[0]).toEqual({
      t: '2026-08-29T00:00:00.000Z',
      values: { new: 1, returning: 1 },
    });
  });

  it('returns a zero repeat share when the period has no completed visits', async () => {
    const [widget] = await widgets([
      ClientsAnalyticsWidgetKey.REPEAT_VISIT_SHARE,
    ]);
    expect(widget.metric?.value).toBe(0);
    expect(
      widget.series?.points.every(
        (point) => point.values.new === 0 && point.values.returning === 0,
      ),
    ).toBe(true);
  });

  it('counts the sleeping tab of the client list today and charts the recency buckets', async () => {
    aggregates.clientRecency.mockResolvedValueOnce([
      recency(ClientRecencyBucket.DAYS_90_PLUS, 2, 4, '100.00'),
      recency(ClientRecencyBucket.DAYS_30_60, 1, 1, '10.00'),
      recency(ClientRecencyBucket.DAYS_60_90, 1, 2, '50.00'),
    ]);
    clientList.segmentCounts.mockResolvedValueOnce({ sleeping: 3 });

    const [widget] = await widgets([ClientsAnalyticsWidgetKey.DORMANT_CLIENTS]);

    expect(widget.kind).toBe(WidgetKind.BREAKDOWN);
    expect(widget.metric).toMatchObject({
      value: 3,
      higherIsBetter: false,
      unit: MetricUnit.COUNT,
    });
    expect(widget.metric?.previousValue).toBeUndefined();
    expect(clientList.segmentCounts).toHaveBeenCalledWith('biz', {
      today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
    expect(widget.breakdown).toEqual({
      dimension: 'recency',
      total: 4,
      items: [
        {
          id: ClientRecencyBucket.DAYS_30_60,
          label: '30–60 days',
          value: 1,
          secondaryValue: 10,
          sharePct: 25,
        },
        {
          id: ClientRecencyBucket.DAYS_60_90,
          label: '60–90 days',
          value: 1,
          secondaryValue: 25,
          sharePct: 25,
        },
        {
          id: ClientRecencyBucket.DAYS_90_PLUS,
          label: '90+ days',
          value: 2,
          secondaryValue: 25,
          sharePct: 50,
        },
      ],
    });
    expect(widget.meta?.currency).toBe('USD');
    expect(aggregates.clientRecency).toHaveBeenCalledExactlyOnceWith(
      'biz',
      range.to,
      'UTC',
    );
    expect(aggregates.clientCohort).not.toHaveBeenCalled();
  });

  it('keeps every recency bucket when nobody is silent', async () => {
    const [widget] = await widgets([ClientsAnalyticsWidgetKey.DORMANT_CLIENTS]);
    expect(widget.metric?.value).toBe(0);
    expect(widget.breakdown?.items.map((item) => item.value)).toEqual([
      0, 0, 0,
    ]);
    expect(widget.breakdown?.total).toBe(0);
  });

  it('divides period revenue by distinct clients, not by the sum of bucket clients', async () => {
    aggregates.clientCohort.mockResolvedValueOnce({
      summary: summary({
        activeClients: 2,
        revenue: new Prisma.Decimal('10.00'),
      }),
      series: [
        bucket('2026-09-01', {
          activeClients: 2,
          revenue: new Prisma.Decimal('6.00'),
        }),
        bucket('2026-09-02', {
          activeClients: 1,
          revenue: new Prisma.Decimal('4.00'),
        }),
      ],
    });
    aggregates.clientRevenue
      .mockResolvedValueOnce(revenueTotals(2, '10.00'))
      .mockResolvedValueOnce(revenueTotals(0, '0'));
    aggregates.clientRevenueSeries.mockResolvedValueOnce([
      {
        bucket: new Date('2026-09-01T00:00:00.000Z'),
        revenue: MoneyUtils.decimal('6.00'),
        activeClients: 2,
      },
      {
        bucket: new Date('2026-09-02T00:00:00.000Z'),
        revenue: MoneyUtils.decimal('4.00'),
        activeClients: 1,
      },
    ]);

    const [widget] = await widgets([
      ClientsAnalyticsWidgetKey.REVENUE_PER_CLIENT,
    ]);

    expect(widget.metric).toMatchObject({
      value: 5,
      unit: MetricUnit.CURRENCY,
      higherIsBetter: true,
      spark: [3, 4, 0],
    });
    expect(widget.meta?.currency).toBe('USD');
    expect(aggregates.clientRecency).not.toHaveBeenCalled();
  });

  it('quantizes revenue per client half-up and returns zero when nobody visited', async () => {
    aggregates.clientCohort.mockResolvedValueOnce({
      summary: summary({
        activeClients: 3,
        revenue: new Prisma.Decimal('10.00'),
      }),
      series: [],
    });
    aggregates.clientRevenue.mockResolvedValueOnce(revenueTotals(3, '10.00'));
    const [uneven] = await widgets([
      ClientsAnalyticsWidgetKey.REVENUE_PER_CLIENT,
    ]);
    expect(uneven.metric?.value).toBe(3.33);

    aggregates.clientCohort.mockResolvedValueOnce({
      summary: summary(),
      series: [],
    });
    const [empty] = await widgets([
      ClientsAnalyticsWidgetKey.REVENUE_PER_CLIENT,
    ]);
    expect(empty.metric?.value).toBe(0);
  });

  it('merges service and product revenue by client without double-counting the client', async () => {
    aggregates.clientRevenue
      .mockResolvedValueOnce(revenueTotals(1, '100.00'))
      .mockResolvedValueOnce(revenueTotals(0, '0'));
    ordersAggregates.clientRevenue
      .mockResolvedValueOnce(orderRevenue(2, '100.00', 1))
      .mockResolvedValueOnce(orderRevenue(0, '0'));

    const [widget] = await widgets([
      ClientsAnalyticsWidgetKey.REVENUE_PER_CLIENT,
    ]);

    expect(widget.metric?.value).toBe(100);
  });

  it('skips the previous period when comparison is off', async () => {
    range.compareWithPrevious = false;
    const result = await widgets([
      ClientsAnalyticsWidgetKey.NEW_CLIENTS,
      ClientsAnalyticsWidgetKey.REPEAT_VISIT_SHARE,
      ClientsAnalyticsWidgetKey.DORMANT_CLIENTS,
    ]);

    expect(aggregates.clientCohort).toHaveBeenCalledTimes(1);
    expect(aggregates.clientRecency).toHaveBeenCalledTimes(1);
    expect(
      result.every((widget) => widget.metric?.previousValue === undefined),
    ).toBe(true);
    expect(
      result.every((widget) => widget.meta?.previousPeriod === undefined),
    ).toBe(true);
    expect(
      result.find(
        (widget) => widget.key === ClientsAnalyticsWidgetKey.REPEAT_VISIT_SHARE,
      )?.series?.comparisonPoints,
    ).toBeUndefined();
  });

  it('returns widgets in the requested order and loads only the data each key needs', async () => {
    const keys = [
      ClientsAnalyticsWidgetKey.REVENUE_PER_CLIENT,
      ClientsAnalyticsWidgetKey.DORMANT_CLIENTS,
      ClientsAnalyticsWidgetKey.NEW_CLIENTS,
    ];
    const result = await widgets(keys);
    expect(result.map((widget) => widget.key)).toEqual(keys);

    for (const key of Object.values(ClientsAnalyticsWidgetKey)) {
      vi.clearAllMocks();
      rangeService.resolveForBrand.mockResolvedValue(range);
      aggregates.clientCohort.mockResolvedValue({
        summary: summary(),
        series: [],
      });
      aggregates.clientRecency.mockResolvedValue([]);
      await widgets([key]);
      if (key === ClientsAnalyticsWidgetKey.DORMANT_CLIENTS) {
        expect(aggregates.clientRecency).toHaveBeenCalled();
        expect(aggregates.clientCohort).not.toHaveBeenCalled();
      } else if (key === ClientsAnalyticsWidgetKey.NEW_CLIENTS_BY_SOURCE) {
        expect(clients.countAcquiredBySource).toHaveBeenCalled();
        expect(aggregates.clientCohort).not.toHaveBeenCalled();
        expect(aggregates.clientRecency).not.toHaveBeenCalled();
      } else {
        expect(aggregates.clientCohort).toHaveBeenCalled();
        expect(aggregates.clientRecency).not.toHaveBeenCalled();
      }
    }
  });

  describe('NEW_CLIENTS_BY_SOURCE', () => {
    it('counts clients acquired in the period by source, labels in Russian', async () => {
      clients.countAcquiredBySource.mockResolvedValue([
        { source: 'VK', count: 1 },
        { source: null, count: 1 },
        { source: 'INSTAGRAM', count: 2 },
      ]);

      const [widget] = await service.getWidgets('brand-1', {
        keys: [ClientsAnalyticsWidgetKey.NEW_CLIENTS_BY_SOURCE],
      } as ClientsAnalyticsRequestDto);

      expect(clients.countAcquiredBySource).toHaveBeenCalledExactlyOnceWith(
        'brand-1',
        range.from,
        range.to,
      );
      expect(aggregates.clientCohort).not.toHaveBeenCalled();
      expect(widget.kind).toBe(WidgetKind.BREAKDOWN);
      expect(widget.breakdown).toEqual({
        dimension: 'acquisitionSource',
        total: 4,
        items: [
          { id: 'INSTAGRAM', label: 'Instagram', value: 2, sharePct: 50 },
          { id: 'NONE', label: 'Не указан', value: 1, sharePct: 25 },
          { id: 'VK', label: 'ВКонтакте', value: 1, sharePct: 25 },
        ],
      });
      expect(widget.meta?.previousPeriod).toBeUndefined();
    });
  });
});
