import { BookingStatus } from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { AnalyticsKpiFactory } from '../../../dashboard/factories/analytics-kpi.factory.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { BookingReportChannel } from '../../enums/booking-report-channel.enum.js';
import { BookingsPeriodData, BookingsReportData } from '../interfaces/bookings-report-data.interface.js';
import { BookingsReportFactory } from './bookings-report.factory.js';

const day = (n: number) => new Date(Date.UTC(2026, 10, n));
const money = (v: string) => MoneyUtils.decimal(v);

function period(from: number, counts: Record<string, number[]>, lost: string): BookingsPeriodData {
  const byStatus = new Map<BookingStatus, { count: number; revenue: ReturnType<typeof money>; duration: number }>();
  const series: BookingsPeriodData['series'] = [];
  for (const [status, perDay] of Object.entries(counts)) {
    perDay.forEach((count, i) =>
      series.push({ bucket: day(from + i), status: status as BookingStatus, count, revenue: money('10'), duration: 0 }),
    );
    byStatus.set(status as BookingStatus, {
      count: perDay.reduce((a, b) => a + b, 0),
      revenue: money('0'),
      duration: 0,
    });
  }
  const totalCount = [...byStatus.values()].reduce((a, v) => a + v.count, 0);
  return {
    snapshot: { byStatus, totalCount, totalRevenue: money('0'), totalDuration: 0 },
    series,
    lostRevenue: money(lost),
  };
}

function data(compare: boolean): BookingsReportData {
  return {
    range: {
      from: day(10),
      to: day(12),
      previousFrom: day(8),
      previousTo: day(10),
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
      currency: 'BYN',
      compareWithPrevious: compare,
      dataSince: new Date('2020-01-01T00:00:00.000Z'),
      previousHasData: true,
    },
    current: period(10, { COMPLETED: [3, 1], CANCELLED: [1, 1], PENDING: [0, 2] }, '40'),
    previous: compare ? period(8, { COMPLETED: [2, 2], CANCELLED: [0, 4] }, '100') : undefined,
    channels: [{ channel: BookingChannel.MANUAL, byOwnStaff: false, offHours: false, count: 4, cancelled: 1 }],
    leadTimes: [{ days: 0, count: 4, cancelled: 1, totalDays: 0 }],
    cancellations: { byClient: 1, bySalon: 1, late: 1 },
    noShowClients: [
      { clientId: 'c1', firstName: 'Анна', lastName: 'Иванова', noShows: 2, cancellations: 1, bookings: 5, lastVisitAt: day(1) },
    ],
  };
}

describe('BookingsReportFactory', () => {
  const buckets = new DashboardBucketFactory();
  const factory = new BookingsReportFactory(buckets, new AnalyticsKpiFactory(buckets));

  it('counts bookings with the previous period and the share of the period', () => {
    const { tiles } = factory.build(data(true));
    expect(tiles.total.value).toBe(8);
    expect(tiles.total.previous).toBe(8);
    expect(tiles.completed.kpi.value).toBe(4);
    expect(tiles.completed.sharePct).toBe(50);
    expect(tiles.completed.kpi.higherIsBetter).toBe(true);
  });

  it('marks cancellations and lost money as better when lower', () => {
    const { tiles } = factory.build(data(true));
    expect(tiles.cancelled.kpi.higherIsBetter).toBe(false);
    expect(tiles.cancelled.kpi.deltaPct).toBe(-50);
    expect(tiles.lostRevenue.higherIsBetter).toBe(false);
    expect(tiles.lostRevenue.value).toBe(40);
  });

  it('splits each day by status and matches the previous total by index', () => {
    const { daily } = factory.build(data(true));
    expect(daily).toHaveLength(2);
    expect(daily[1]).toMatchObject({ completed: 1, upcoming: 2, cancelled: 1, noShow: 0, previousTotal: 6 });
  });

  it('has no previous values when the comparison is off', () => {
    const report = factory.build(data(false));
    expect(report.tiles.total.previous).toBeNull();
    expect(report.daily.every((d) => d.previousTotal === null)).toBe(true);
  });

  it('names the no-show clients and shapes the channels and cancellations', () => {
    const report = factory.build(data(true));
    expect(report.noShowClients[0]).toMatchObject({ name: 'Анна Иванова', noShows: 2 });
    expect(report.channels.rows.find((r) => r.channel === BookingReportChannel.ADMIN)?.count).toBe(4);
    expect(report.cancellations).toEqual({ byClient: 1, bySalon: 1, lateCount: 1, noShow: 0 });
  });
});
