import { BookingStatus } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { MetricUnit } from '../enums/metric-unit.enum.js';
import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';
import { SeriesGranularity } from '../enums/series-granularity.enum.js';
import { AnalyticsOverviewData } from '../interfaces/analytics-overview-data.interface.js';
import { AnalyticsPeriodData } from '../interfaces/analytics-period-data.interface.js';
import { AnalyticsKpiFactory } from './analytics-kpi.factory.js';
import { AnalyticsOverviewFactory } from './analytics-overview.factory.js';
import { DashboardBucketFactory } from './dashboard-bucket.factory.js';

const TZ = 'UTC';
const day = (n: number) => new Date(Date.UTC(2026, 10, n));
const money = (v: string) => MoneyUtils.decimal(v);

function dayMetrics(capacityMinutes: number, bookedMinutes: number) {
  return {
    capacityMinutes,
    bookedMinutes,
    pct: capacityMinutes ? (bookedMinutes / capacityMinutes) * 100 : 0,
    closed: capacityMinutes === 0,
    bookingCount: 0,
    servicesTotal: 0,
    sessionCount: 0,
    sessionMinutes: 0,
    seats: 0,
    seatsTaken: 0,
  };
}

function period(from: Date, to: Date, factor: number): AnalyticsPeriodData {
  const services = money(String(100 * factor));
  const products = money(String(20 * factor));
  const loyalty = money('0');
  return {
    from,
    to,
    revenue: {
      services,
      products,
      loyalty,
      total: services.plus(products),
      visits: 2 * factor,
      avgCheck: money('60'),
      byKind: [
        { kind: RevenueSaleType.SERVICE, revenue: services },
        { kind: RevenueSaleType.PRODUCT, revenue: products },
        { kind: RevenueSaleType.CERTIFICATE, revenue: money('0') },
        { kind: RevenueSaleType.ABONEMENT, revenue: money('0') },
      ],
      bookingSnapshot: {
        byStatus: new Map([
          [
            BookingStatus.COMPLETED,
            { count: 2, revenue: services, duration: 0 },
          ],
          [
            BookingStatus.CONFIRMED,
            { count: 1, revenue: money('0'), duration: 0 },
          ],
          [
            BookingStatus.NO_SHOW,
            { count: 1, revenue: money('30'), duration: 0 },
          ],
        ]),
        totalCount: 4,
        totalRevenue: services,
        totalDuration: 0,
      },
      productSeries: [{ bucket: from, revenue: products }],
    },
    completedSeries: [
      {
        bucket: from,
        status: BookingStatus.COMPLETED,
        count: 2 * factor,
        revenue: services,
        duration: 0,
      },
    ],
    loyaltySeries: [],
    occupancy: {
      timezone: TZ,
      slotIntervalMinutes: 15,
      result: {
        summary: dayMetrics(200, 50),
        byDay: {
          [from.toISOString().slice(0, 10)]: dayMetrics(100, 50),
          [new Date(from.getTime() + 86_400_000).toISOString().slice(0, 10)]:
            dayMetrics(100, 0),
        },
        byWeek: {},
        byMonth: {},
        byHour: {},
        byHourOfWeek: { '1-10': dayMetrics(60, 30) },
        byStaff: {},
        total: {
          capacityMinutes: 0,
          bookedMinutes: 0,
          sessionMinutes: 0,
          seats: 0,
          seatsTaken: 0,
        },
        byStaffWeek: {},
        staffDays: {},
      },
    },
    cohort: {
      summary: {
        newVisits: 1,
        returningVisits: 3,
        activeClients: 3,
        revenue: money('0'),
      },
      series: [
        {
          bucket: from,
          newVisits: 1,
          returningVisits: 3,
          activeClients: 3,
          revenue: money('0'),
        },
      ],
    },
  };
}

function data(compare: boolean): AnalyticsOverviewData {
  return {
    range: {
      from: day(10),
      to: day(12),
      previousFrom: day(8),
      previousTo: day(10),
      granularity: SeriesGranularity.DAY,
      timezone: TZ,
      currency: 'BYN',
      compareWithPrevious: compare,
      dataSince: new Date('2020-01-01T00:00:00.000Z'),
      previousHasData: true,
    },
    current: period(day(10), day(12), 2),
    previous: compare ? period(day(8), day(10), 1) : undefined,
    lostRevenue: money('30'),
  };
}

describe('AnalyticsOverviewFactory', () => {
  const buckets = new DashboardBucketFactory();
  const factory = new AnalyticsOverviewFactory(
    buckets,
    new AnalyticsKpiFactory(buckets),
  );

  it('builds revenue from services, products and loyalty and reconciles the total', () => {
    const { kpis } = factory.build(data(true));
    expect(kpis.revenue.unit).toBe(MetricUnit.CURRENCY);
    expect(kpis.revenue.value).toBe(240);
    expect(kpis.revenue.points.map((p) => p.value)).toEqual([240, 0]);
    expect(kpis.revenue.points[0].to).toBe(day(11).toISOString());
  });

  it('matches previous points to the current ones by index with the previous value and delta', () => {
    const { kpis } = factory.build(data(true));
    expect(kpis.revenue.previous).toBe(120);
    expect(kpis.revenue.deltaPct).toBe(100);
    expect(kpis.revenue.previousPoints).toHaveLength(
      kpis.revenue.points.length,
    );
    expect(kpis.revenue.previousPoints[0].from).toBe(day(8).toISOString());
  });

  it('has no previous values when the comparison is off', () => {
    const { kpis } = factory.build(data(false));
    expect(kpis.revenue.previous).toBeNull();
    expect(kpis.revenue.deltaPct).toBeNull();
    expect(kpis.revenue.previousPoints).toEqual([]);
  });

  it('has no delta when the previous period was empty', () => {
    const input = data(true);
    input.previous!.revenue.total = money('0');
    expect(factory.build(input).kpis.revenue.deltaPct).toBeNull();
  });

  it('counts the average check per bucket and zero without visits', () => {
    const { kpis } = factory.build(data(true));
    expect(kpis.avgCheck.points.map((p) => p.value)).toEqual([60, 0]);
  });

  it('computes occupancy per bucket and repeat visits as a share of completed visits', () => {
    const { kpis } = factory.build(data(true));
    expect(kpis.occupancyPct.value).toBe(25);
    expect(kpis.occupancyPct.points.map((p) => p.value)).toEqual([50, 0]);
    expect(kpis.repeatVisitsPct.value).toBe(75);
    expect(kpis.repeatVisitsPct.unit).toBe(MetricUnit.PERCENT);
  });

  it('summarises bookings by status with upcoming as pending and confirmed', () => {
    expect(factory.build(data(true)).bookings).toEqual({
      total: 4,
      completed: 2,
      upcoming: 1,
      cancelled: 0,
      noShow: 1,
      lostRevenue: 30,
    });
  });

  it('shares revenue by kind that add up to the total', () => {
    const { revenueByKind } = factory.build(data(true));
    expect(revenueByKind.map((r) => r.amount)).toEqual([200, 40, 0, 0]);
    expect(revenueByKind[0].sharePct).toBe(83.3);
  });
});
