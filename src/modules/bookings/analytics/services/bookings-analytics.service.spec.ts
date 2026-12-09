import { BookingStatus, Prisma, StaffShift } from '@prisma/client';
import { LocaleService } from '../../../../shared/i18n/locale.service.js';
import { BookingTrafficService } from '../../../booking-traffic/services/booking-traffic.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { MetricGrowth } from '../../../dashboard/enums/metric-growth.enum.js';
import { MetricUnit } from '../../../dashboard/enums/metric-unit.enum.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { WidgetKind } from '../../../dashboard/enums/widget-kind.enum.js';
import { DashboardBucketFactory } from '../../../dashboard/factories/dashboard-bucket.factory.js';
import { DashboardMetricFactory } from '../../../dashboard/factories/dashboard-metric.factory.js';
import { DashboardSeriesFactory } from '../../../dashboard/factories/dashboard-series.factory.js';
import { ResolvedRange } from '../../../dashboard/interfaces/resolved-range.interface.js';
import { DashboardRangeService } from '../../../dashboard/services/dashboard-range.service.js';
import { StaffService } from '../../../staff/services/staff.service.js';
import { BookingsAggregatesService } from '../../aggregates/services/bookings-aggregates.service.js';
import { AggregateRange } from '../../interfaces/aggregate-range.interface.js';
import { AggregateSnapshot } from '../../interfaces/aggregate-snapshot.interface.js';
import { BookingsAnalyticsRequestDto } from '../dto/bookings-analytics-request.dto.js';
import { BookingsAnalyticsWidgetKey } from '../enums/bookings-analytics-widget-key.enum.js';
import { BookingsAnalyticsService } from './bookings-analytics.service.js';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import { TrafficSourceTotalsRow } from '../../interfaces/traffic-source-totals-row.interface.js';
import { OccupancyReadService } from '../../../occupancy/services/occupancy-read.service.js';
import { SeriesRow } from '../../interfaces/series-row.interface.js';

function snapshot(
  counts: Partial<
    Record<
      BookingStatus,
      { count?: number; duration?: number; revenue?: string }
    >
  > = {},
): AggregateSnapshot {
  const byStatus = new Map<
    BookingStatus,
    { count: number; revenue: Prisma.Decimal; duration: number }
  >();
  let totalCount = 0;
  let totalDuration = 0;
  let totalRevenue = MoneyUtils.decimal(0);
  for (const [status, v] of Object.entries(counts)) {
    const entry = {
      count: v?.count ?? 0,
      duration: v?.duration ?? 0,
      revenue: MoneyUtils.decimal(v?.revenue),
    };
    byStatus.set(status as BookingStatus, entry);
    totalCount += entry.count;
    totalDuration += entry.duration;
    totalRevenue = totalRevenue.plus(entry.revenue);
  }
  return { byStatus, totalCount, totalRevenue, totalDuration };
}

function lost(total: string): Prisma.Decimal {
  return MoneyUtils.decimal(total);
}

function shift(
  date: string,
  startTime: string,
  endTime: string,
  staffId = 'staff-1',
): StaffShift {
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  return {
    id: `${staffId}-${date}`,
    staffId,
    date: new Date(`${date}T00:00:00.000Z`),
    startTime: new Date(Date.UTC(1970, 0, 1, sh, sm)),
    endTime: new Date(Date.UTC(1970, 0, 1, eh, em)),
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

describe('BookingsAnalyticsService', () => {
  const aggregates = {
    snapshot: vi.fn(),
    series: vi.fn(),
    lostRevenue: vi.fn(),
    occupancyBookedMinutes: vi.fn(),
    trafficSourceTotals: vi.fn(),
  };
  const traffic = { trafficBySource: vi.fn() };
  const locale = new LocaleService();
  locale.onModuleInit();
  const rangeService = { resolve: vi.fn() };
  const staffService = { listShiftsInRange: vi.fn() };
  const occupancy = { calculateRange: vi.fn() };
  const bucketService = new DashboardBucketFactory();

  let range: ResolvedRange;
  let service: BookingsAnalyticsService;

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useRealTimers();
    // A fully-past window so "visits held" caps at range.to, not at now.
    range = {
      from: new Date('2026-09-01T00:00:00.000Z'),
      to: new Date('2026-09-04T00:00:00.000Z'),
      previousFrom: new Date('2026-08-29T00:00:00.000Z'),
      previousTo: new Date('2026-09-01T00:00:00.000Z'),
      granularity: SeriesGranularity.DAY,
      timezone: 'UTC',
      currency: 'USD',
      compareWithPrevious: true,
    };
    rangeService.resolve.mockResolvedValue(range);
    aggregates.snapshot.mockResolvedValue(snapshot());
    aggregates.series.mockResolvedValue([]);
    aggregates.lostRevenue.mockResolvedValue(lost('0'));
    aggregates.occupancyBookedMinutes.mockResolvedValue({
      pastHeldMinutes: 0,
      futureConfirmedMinutes: 0,
    });
    staffService.listShiftsInRange.mockResolvedValue([]);
    occupancy.calculateRange.mockImplementation(
      async (_locationId: string, from: string, to: string, staffIds?: string[]) => {
        const fromDate = new Date(`${from}T00:00:00.000Z`);
        const toDate = new Date(`${to}T00:00:00.000Z`);
        const toExclusive = new Date(toDate.getTime() + 86_400_000);
        const aggregateRange: AggregateRange = {
          locationIds: ['biz'],
          from: fromDate,
          to: toExclusive,
          ...(staffIds?.[0] ? { staffId: staffIds[0] } : {}),
        };
        const booked = await aggregates.occupancyBookedMinutes(
          aggregateRange,
          new Date(),
        );
        const allShifts: StaffShift[] = staffIds
          ? await staffService.listShiftsInRange(
              'biz',
              fromDate,
              toDate,
              staffIds,
            )
          : await staffService.listShiftsInRange('biz', fromDate, toDate);
        const shifts: StaffShift[] = staffIds
          ? allShifts.filter((item) => staffIds.includes(item.staffId))
          : allShifts;
        const isCurrent = from === range.from.toISOString().slice(0, 10);
        const series: SeriesRow[] = isCurrent
          ? await aggregates.series({
              ...aggregateRange,
              granularity: range.granularity,
              timezone: range.timezone,
              statuses: [
                BookingStatus.PENDING,
                BookingStatus.CONFIRMED,
                BookingStatus.COMPLETED,
              ],
            }, false)
          : [];
        const capacityMinutes = shifts.reduce(
          (total, item) =>
            total +
            (item.endTime.getUTCHours() * 60 + item.endTime.getUTCMinutes()) -
            (item.startTime.getUTCHours() * 60 + item.startTime.getUTCMinutes()),
          0,
        );
        const byDay = Object.fromEntries(
          Array.from({ length: Math.max(1, Math.round((toExclusive.getTime() - fromDate.getTime()) / 86_400_000)) }, (_, index) => {
            const date = new Date(fromDate.getTime() + index * 86_400_000)
              .toISOString()
              .slice(0, 10);
            const duration = series
              .filter((row) => row.bucket.toISOString().slice(0, 10) === date)
              .reduce((total, row) => total + row.duration, 0);
            return [date, {
              capacityMinutes: shifts
                .filter((item) => item.date.toISOString().slice(0, 10) === date)
                .reduce((total, item) => total +
                  (item.endTime.getUTCHours() * 60 + item.endTime.getUTCMinutes()) -
                  (item.startTime.getUTCHours() * 60 + item.startTime.getUTCMinutes()), 0),
              bookedMinutes: duration,
              pct: 0,
              closed: false,
              bookingCount: 0,
              servicesTotal: 0,
            }];
          }),
        );
        return {
          result: {
            summary: {
              capacityMinutes,
              bookedMinutes:
                booked.pastHeldMinutes + booked.futureConfirmedMinutes,
              pct: capacityMinutes
                ? ((booked.pastHeldMinutes + booked.futureConfirmedMinutes) /
                    capacityMinutes) *
                  100
                : 0,
              closed: capacityMinutes === 0,
            },
            byDay,
            byWeek: {},
            byMonth: {},
            byHour: {},
            byHourOfWeek: {},
            byStaff: {},
            byStaffWeek: {},
            staffDays: {},
          },
          timezone: range.timezone,
          slotIntervalMinutes: 30,
        };
      },
    );
    service = new BookingsAnalyticsService(
      rangeService as unknown as DashboardRangeService,
      aggregates as unknown as BookingsAggregatesService,
      occupancy as unknown as OccupancyReadService,
      new DashboardMetricFactory(),
      new DashboardSeriesFactory(bucketService),
      bucketService,
      traffic as unknown as BookingTrafficService,
      locale,
    );
  });

  async function widgets(
    keys: BookingsAnalyticsWidgetKey[],
    overrides: Partial<BookingsAnalyticsRequestDto> = {},
  ) {
    return service.getWidgets('biz', {
      keys,
      ...overrides,
    } as BookingsAnalyticsRequestDto);
  }

  describe('OCCUPANCY', () => {
    it('divides booked hours by shift hours and reports both in an hours breakdown', async () => {
      // 2 shifts of 5h + 5h = 600 min capacity; booked 240 + 60 = 300 min → 50%.
      staffService.listShiftsInRange.mockResolvedValue([
        shift('2026-09-01', '09:00', '14:00'),
        shift('2026-09-02', '09:00', '14:00'),
      ]);
      aggregates.occupancyBookedMinutes.mockResolvedValue({
        pastHeldMinutes: 240,
        futureConfirmedMinutes: 60,
      });

      const [widget] = await widgets([BookingsAnalyticsWidgetKey.OCCUPANCY]);

      expect(widget.kind).toBe(WidgetKind.METRIC);
      expect(widget.metric).toMatchObject({
        value: 50,
        unit: MetricUnit.PERCENT,
        higherIsBetter: true,
      });
      expect(widget.breakdown).toEqual({
        dimension: 'hours',
        total: 10,
        items: [
          { id: 'booked', label: 'Booked', value: 5 },
          { id: 'capacity', label: 'Capacity', value: 10 },
        ],
      });
    });

    it('returns 0% and no divide-by-zero when there are no shifts', async () => {
      aggregates.occupancyBookedMinutes.mockResolvedValue({
        pastHeldMinutes: 120,
        futureConfirmedMinutes: 0,
      });
      const [widget] = await widgets([BookingsAnalyticsWidgetKey.OCCUPANCY]);
      expect(widget.metric?.value).toBe(0);
      expect(widget.breakdown?.total).toBe(0);
    });

    it('filters capacity to the requested staff member', async () => {
      staffService.listShiftsInRange.mockResolvedValue([
        shift('2026-09-01', '09:00', '14:00', 'staff-1'),
        shift('2026-09-01', '09:00', '19:00', 'staff-2'),
      ]);
      aggregates.occupancyBookedMinutes.mockResolvedValue({
        pastHeldMinutes: 150,
        futureConfirmedMinutes: 0,
      });

      const [widget] = await widgets([BookingsAnalyticsWidgetKey.OCCUPANCY], {
        staffId: 'staff-1',
      });

      // Only staff-1's 5h (300 min) counts as capacity → 150/300 = 50%.
      expect(widget.breakdown?.total).toBe(5);
      expect(widget.metric?.value).toBe(50);
    });

    it('builds the booked-hours spark from serviceDuration per bucket', async () => {
      staffService.listShiftsInRange.mockResolvedValue([
        shift('2026-09-01', '09:00', '19:00'),
      ]);
      aggregates.occupancyBookedMinutes.mockResolvedValue({
        pastHeldMinutes: 90,
        futureConfirmedMinutes: 0,
      });
      aggregates.series.mockResolvedValue([
        {
          bucket: new Date('2026-09-01T00:00:00.000Z'),
          status: null,
          count: 1,
          revenue: MoneyUtils.decimal(0),
          duration: 90,
        },
        {
          bucket: new Date('2026-09-03T00:00:00.000Z'),
          status: null,
          count: 1,
          revenue: MoneyUtils.decimal(0),
          duration: 30,
        },
      ]);

      const [widget] = await widgets([BookingsAnalyticsWidgetKey.OCCUPANCY]);

      // 3 daily buckets; duration/60 hours, empty bucket zero-filled. Previous window has no series.
      expect(aggregates.series).toHaveBeenCalledTimes(1);
      expect(widget.metric?.spark).toEqual([1.5, 0, 0.5]);
    });

    it('queries occupancy sources over the full range and shifts over its calendar days', async () => {
      await widgets([BookingsAnalyticsWidgetKey.OCCUPANCY]);
      expect(aggregates.occupancyBookedMinutes).toHaveBeenCalledTimes(2);
      expect(aggregates.series).toHaveBeenCalledTimes(1);
      const passedRange: AggregateRange =
        aggregates.occupancyBookedMinutes.mock.calls[0][0];
      expect(passedRange).toMatchObject({
        locationIds: ['biz'],
        from: range.from,
        to: range.to,
      });
      const previousRange: AggregateRange =
        aggregates.occupancyBookedMinutes.mock.calls[1][0];
      expect(previousRange).toMatchObject({
        locationIds: ['biz'],
        from: range.previousFrom,
        to: range.previousTo,
      });
      // Inclusive shift-date bounds: last day is range.to minus one day (2026-09-03), not 09-04.
      expect(staffService.listShiftsInRange).toHaveBeenNthCalledWith(
        1,
        'biz',
        new Date('2026-09-01T00:00:00.000Z'),
        new Date('2026-09-03T00:00:00.000Z'),
      );
      // Previous window 2026-08-29 inclusive through 2026-08-31 (previousTo minus one day).
      expect(staffService.listShiftsInRange).toHaveBeenNthCalledWith(
        2,
        'biz',
        new Date('2026-08-29T00:00:00.000Z'),
        new Date('2026-08-31T00:00:00.000Z'),
      );
    });

    it('resolves the shift-capacity window in the business timezone, not UTC', async () => {
      // For a +03:00 business, local 2026-09-01 00:00 is 2026-08-31T21:00Z. A UTC-component read
      // would wrongly land on 2026-08-31; the local-day resolution must keep it on 2026-09-01.
      range.timezone = 'Europe/Moscow';
      range.from = new Date('2026-08-31T21:00:00.000Z'); // 2026-09-01 00:00 local
      range.to = new Date('2026-09-02T21:00:00.000Z'); // 2026-09-03 00:00 local (exclusive)

      await widgets([BookingsAnalyticsWidgetKey.OCCUPANCY]);

      // Inclusive local bounds: 2026-09-01 .. 2026-09-02 (to minus one local day).
      expect(staffService.listShiftsInRange).toHaveBeenCalledWith(
        'biz',
        new Date('2026-09-01T00:00:00.000Z'),
        new Date('2026-09-02T00:00:00.000Z'),
      );
    });
  });

  describe('VISITS_HELD', () => {
    it('is held over completed+confirmed against all due outcomes', async () => {
      aggregates.snapshot.mockResolvedValue(
        snapshot({
          [BookingStatus.COMPLETED]: { count: 6 },
          [BookingStatus.CONFIRMED]: { count: 2 },
          [BookingStatus.CANCELLED]: { count: 1 },
          [BookingStatus.NO_SHOW]: { count: 1 },
          [BookingStatus.PENDING]: { count: 5 }, // pending is not "due", excluded from both sides
        }),
      );
      const [widget] = await widgets([BookingsAnalyticsWidgetKey.VISITS_HELD]);
      // (6+2) / (6+2+1+1) = 8/10 = 80%.
      expect(widget.metric).toMatchObject({
        value: 80,
        unit: MetricUnit.PERCENT,
        higherIsBetter: true,
      });
    });

    it('returns 0% when nothing was due in the period', async () => {
      const [widget] = await widgets([BookingsAnalyticsWidgetKey.VISITS_HELD]);
      expect(widget.metric?.value).toBe(0);
    });

    it('caps the snapshot upper bound at now for a period that runs into the future', async () => {
      vi.useFakeTimers();
      const now = new Date('2026-09-02T12:00:00.000Z');
      vi.setSystemTime(now);
      range.to = new Date('2026-09-10T00:00:00.000Z'); // future end
      range.previousTo = new Date('2026-09-04T00:00:00.000Z'); // previous window also runs past now

      await widgets([BookingsAnalyticsWidgetKey.VISITS_HELD]);

      expect(aggregates.snapshot).toHaveBeenCalledTimes(2);
      const passedRange: AggregateRange = aggregates.snapshot.mock.calls[0][0];
      expect(passedRange.from).toEqual(range.from);
      expect(passedRange.to).toEqual(now);
      const previousRange: AggregateRange =
        aggregates.snapshot.mock.calls[1][0];
      expect(previousRange.from).toEqual(range.previousFrom);
      expect(previousRange.to).toEqual(now);
    });
  });

  describe('LOST_REVENUE', () => {
    it('reports total lost money without a cause breakdown', async () => {
      aggregates.lostRevenue.mockResolvedValue(lost('120.00'));
      const [widget] = await widgets([BookingsAnalyticsWidgetKey.LOST_REVENUE]);

      expect(widget.metric).toMatchObject({
        value: 120,
        unit: MetricUnit.CURRENCY,
        higherIsBetter: false,
      });
      expect(widget.meta?.currency).toBe('USD');
      expect(widget.breakdown).toBeUndefined();
    });

    it('returns zero when nothing was lost', async () => {
      const [widget] = await widgets([BookingsAnalyticsWidgetKey.LOST_REVENUE]);
      expect(widget.metric?.value).toBe(0);
      expect(widget.breakdown).toBeUndefined();
    });

    it('reports the drop against the previous period', async () => {
      aggregates.lostRevenue
        .mockResolvedValueOnce(lost('80'))
        .mockResolvedValueOnce(lost('100'));
      const [widget] = await widgets([BookingsAnalyticsWidgetKey.LOST_REVENUE]);

      expect(widget.metric).toMatchObject({
        value: 80,
        previousValue: 100,
        deltaPct: -20,
        growth: MetricGrowth.DOWN,
      });
    });
  });

  describe('PENDING_CONFIRMATION', () => {
    it('counts pending bookings over the full period as a count metric', async () => {
      aggregates.snapshot.mockResolvedValue(
        snapshot({ [BookingStatus.PENDING]: { count: 7 } }),
      );
      const [widget] = await widgets([
        BookingsAnalyticsWidgetKey.PENDING_CONFIRMATION,
      ]);
      expect(widget.kind).toBe(WidgetKind.METRIC);
      expect(widget.metric).toMatchObject({
        value: 7,
        unit: MetricUnit.COUNT,
        higherIsBetter: false,
      });
      expect(widget.metric?.previousValue).toBeUndefined();
      expect(aggregates.snapshot).toHaveBeenCalledTimes(1);
    });
  });

  describe('batching and shape', () => {
    it('returns widgets in the requested order', async () => {
      const keys = [
        BookingsAnalyticsWidgetKey.LOST_REVENUE,
        BookingsAnalyticsWidgetKey.OCCUPANCY,
        BookingsAnalyticsWidgetKey.PENDING_CONFIRMATION,
        BookingsAnalyticsWidgetKey.VISITS_HELD,
      ];
      const result = await widgets(keys);
      expect(result.map((w) => w.key)).toEqual(keys);
    });

    it('only issues the queries the requested widgets need', async () => {
      await widgets([BookingsAnalyticsWidgetKey.LOST_REVENUE]);
      expect(aggregates.lostRevenue).toHaveBeenCalledTimes(2);
      expect(aggregates.lostRevenue).toHaveBeenNthCalledWith(1, {
        locationIds: ['biz'],
        from: range.from,
        to: range.to,
      });
      expect(aggregates.lostRevenue).toHaveBeenNthCalledWith(2, {
        locationIds: ['biz'],
        from: range.previousFrom,
        to: range.previousTo,
      });
      expect(aggregates.occupancyBookedMinutes).not.toHaveBeenCalled();
      expect(staffService.listShiftsInRange).not.toHaveBeenCalled();
      expect(aggregates.snapshot).not.toHaveBeenCalled();
    });

    it('does not query the previous period when comparison is off', async () => {
      range.compareWithPrevious = false;
      const [widget] = await widgets([BookingsAnalyticsWidgetKey.LOST_REVENUE]);
      expect(aggregates.lostRevenue).toHaveBeenCalledTimes(1);
      expect(aggregates.lostRevenue).toHaveBeenCalledWith({
        locationIds: ['biz'],
        from: range.from,
        to: range.to,
      });
      expect(widget.metric?.previousValue).toBeUndefined();
    });

    it('compares occupancy, visits held and lost revenue with the previous period', async () => {
      const result = await widgets([
        BookingsAnalyticsWidgetKey.OCCUPANCY,
        BookingsAnalyticsWidgetKey.VISITS_HELD,
        BookingsAnalyticsWidgetKey.LOST_REVENUE,
        BookingsAnalyticsWidgetKey.PENDING_CONFIRMATION,
      ]);
      for (const key of [
        BookingsAnalyticsWidgetKey.OCCUPANCY,
        BookingsAnalyticsWidgetKey.VISITS_HELD,
        BookingsAnalyticsWidgetKey.LOST_REVENUE,
      ]) {
        expect(
          result.find((w) => w.key === key)?.metric?.previousValue,
        ).toEqual(expect.any(Number));
      }
      expect(
        result.find(
          (w) => w.key === BookingsAnalyticsWidgetKey.PENDING_CONFIRMATION,
        )?.metric?.previousValue,
      ).toBeUndefined();
    });
  });

  describe('traffic sources', () => {
    const row = (
      source: TrafficSource | null,
      detail: string | null,
      bookings: number,
      extra: Partial<TrafficSourceTotalsRow> = {},
    ): TrafficSourceTotalsRow => ({
      source,
      detail,
      bookings,
      channelBookings: bookings,
      newClients: 0,
      completedVisits: 0,
      completedRevenue: MoneyUtils.decimal(0),
      ...extra,
    });

    beforeEach(() => {
      aggregates.trafficSourceTotals.mockResolvedValue({
        sources: [
          row(TrafficSource.INSTAGRAM, null, 4, {
            channelBookings: 3,
            newClients: 2,
            completedVisits: 1,
            completedRevenue: MoneyUtils.decimal('25.50'),
          }),
          row(null, null, 2, { channelBookings: 0 }),
        ],
        details: Array.from({ length: 12 }, (_, i) =>
          row(TrafficSource.INSTAGRAM, `camp${String(i).padStart(2, '0')}`, 1),
        ),
        total: row(null, null, 6, {
          channelBookings: 3,
          newClients: 2,
          completedVisits: 1,
          completedRevenue: MoneyUtils.decimal('25.50'),
        }),
      });
      traffic.trafficBySource.mockResolvedValue([
        { source: TrafficSource.INSTAGRAM, views: 30, formOpens: 6 },
        { source: TrafficSource.DIRECT, views: 10, formOpens: 1 },
      ]);
    });

    it('builds the table with source rows, top detail rows and the rest summed', async () => {
      const [widget] = await widgets([
        BookingsAnalyticsWidgetKey.TRAFFIC_SOURCES,
      ]);

      expect(widget.kind).toBe(WidgetKind.TABLE);
      expect(aggregates.trafficSourceTotals).toHaveBeenCalledWith({
        locationIds: ['biz'],
        from: range.from,
        to: range.to,
      });
      expect(traffic.trafficBySource).toHaveBeenCalledWith(
        'biz',
        range.from,
        range.to,
      );
      const table = widget.table!;
      expect(table.columns.map((column) => column.key)).toEqual([
        'views',
        'formOpens',
        'bookings',
        'newClients',
        'completedVisits',
        'completedRevenue',
        'conversionPct',
      ]);
      expect(table.rows[0]).toEqual({
        id: 'INSTAGRAM',
        parentId: null,
        label: 'Instagram',
        values: {
          views: 30,
          formOpens: 6,
          bookings: 4,
          newClients: 2,
          completedVisits: 1,
          completedRevenue: 25.5,
          conversionPct: 10,
        },
      });
      const children = table.rows.filter((r) => r.parentId === 'INSTAGRAM');
      expect(children).toHaveLength(11);
      expect(children[0]).toMatchObject({
        id: 'INSTAGRAM:camp00',
        label: 'camp00',
        values: {
          views: null,
          formOpens: null,
          conversionPct: null,
          bookings: 1,
        },
      });
      expect(children[10]).toMatchObject({
        id: 'INSTAGRAM:__other__',
        label: 'Остальные',
        values: { bookings: 2 },
      });
      expect(
        table.rows.map((r) => r.id).filter((id) => !id.includes(':')),
      ).toEqual(['INSTAGRAM', 'NONE', 'DIRECT']);
      expect(table.rows.find((r) => r.id === 'NONE')).toMatchObject({
        label: 'Не указан',
        values: { views: 0, bookings: 2, conversionPct: null },
      });
      expect(table.rows.find((r) => r.id === 'DIRECT')).toMatchObject({
        label: 'Прямой заход',
        values: { views: 10, formOpens: 1, bookings: 0, conversionPct: 0 },
      });
      expect(table.totals).toEqual({
        views: 40,
        formOpens: 7,
        bookings: 6,
        newClients: 2,
        completedVisits: 1,
        completedRevenue: 25.5,
        conversionPct: 7.5,
      });
      expect(widget.meta?.currency).toBe('USD');
      expect(widget.meta?.previousPeriod).toBeUndefined();
    });

    it('drops views under a staff filter', async () => {
      const [widget] = await widgets(
        [BookingsAnalyticsWidgetKey.TRAFFIC_SOURCES],
        { staffId: 'staff-1' },
      );

      expect(traffic.trafficBySource).not.toHaveBeenCalled();
      expect(aggregates.trafficSourceTotals).toHaveBeenCalledWith(
        expect.objectContaining({ staffId: 'staff-1' }),
      );
      expect(widget.table!.rows[0].values).toMatchObject({
        views: null,
        formOpens: null,
        conversionPct: null,
        bookings: 4,
      });
      expect(widget.table!.totals.views).toBeNull();
      expect(widget.table!.rows.some((r) => r.id === 'DIRECT')).toBe(false);
    });

    it('builds the bookings by source breakdown with new clients', async () => {
      const [widget] = await widgets([
        BookingsAnalyticsWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE,
      ]);

      expect(traffic.trafficBySource).not.toHaveBeenCalled();
      expect(widget.kind).toBe(WidgetKind.BREAKDOWN);
      expect(widget.breakdown).toEqual({
        dimension: 'trafficSource',
        total: 6,
        items: [
          {
            id: 'INSTAGRAM',
            label: 'Instagram',
            value: 4,
            secondaryValue: 2,
            sharePct: 66.7,
          },
          {
            id: 'NONE',
            label: 'Не указан',
            value: 2,
            secondaryValue: 0,
            sharePct: 33.3,
          },
        ],
      });
    });

    it('loads the totals once for both widgets', async () => {
      await widgets([
        BookingsAnalyticsWidgetKey.TRAFFIC_SOURCES,
        BookingsAnalyticsWidgetKey.BOOKINGS_BY_TRAFFIC_SOURCE,
      ]);
      expect(aggregates.trafficSourceTotals).toHaveBeenCalledTimes(1);
    });
  });
});
