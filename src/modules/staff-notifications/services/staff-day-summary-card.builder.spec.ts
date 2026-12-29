import { BookingStatus } from '@prisma/client';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { AnalyticsOverviewController } from '../../dashboard/controllers/analytics-overview.controller.js';
import { DashboardPeriod } from '../../dashboard/enums/dashboard-period.enum.js';
import { SeriesGranularity } from '../../dashboard/enums/series-granularity.enum.js';
import { AnalyticsKpiFactory } from '../../dashboard/factories/analytics-kpi.factory.js';
import { AnalyticsOverviewFactory } from '../../dashboard/factories/analytics-overview.factory.js';
import { DashboardBucketFactory } from '../../dashboard/factories/dashboard-bucket.factory.js';
import { Claim } from '../../access/enums/claim.enum.js';
import { PermissionAccess } from '../../access/enums/permission-access.enum.js';
import { TelegramCardKind } from '../../telegram/enums/telegram-card-kind.enum.js';
import { cardRow } from '../../telegram/testing/telegram-rows.js';
import { StaffDaySummaryCardBuilder } from './staff-day-summary-card.builder.js';

const DAY = '2026-12-04';
const TOMORROW = '2026-12-05';
const NOW = new Date('2026-12-04T19:00:00Z');
const from = new Date('2026-12-03T21:00:00Z');
const to = new Date('2026-12-04T21:00:00Z');
const money = (value: string) => MoneyUtils.decimal(value);

const card = cardRow({
  kind: TelegramCardKind.DAY_SUMMARY,
  brandId: 'brand',
  locationId: 'loc',
  bookingId: null,
  payload: { day: DAY },
});

const emptyDay = {
  capacityMinutes: 480,
  bookedMinutes: 240,
  pct: 50,
  closed: false,
  bookingCount: 0,
  servicesTotal: 0,
  sessionCount: 0,
  sessionMinutes: 0,
  seats: 0,
  seatsTaken: 0,
};

const report = {
  range: {
    from,
    to,
    previousFrom: from,
    previousTo: from,
    granularity: SeriesGranularity.HOUR,
    timezone: 'Europe/Minsk',
    currency: 'BYN',
    compareWithPrevious: false,
    dataSince: null,
    previousHasData: false,
  },
  current: {
    from,
    to,
    revenue: {
      services: money('1000'),
      products: money('240'),
      loyalty: money('0'),
      total: money('1240'),
      visits: 14,
      avgCheck: money('88.57'),
      byKind: [],
      bookingSnapshot: {
        byStatus: new Map([
          [
            BookingStatus.COMPLETED,
            { count: 14, revenue: money('1000'), duration: 0 },
          ],
          [
            BookingStatus.CANCELLED,
            { count: 2, revenue: money('90'), duration: 0 },
          ],
          [
            BookingStatus.NO_SHOW,
            { count: 1, revenue: money('30'), duration: 0 },
          ],
        ]),
        totalCount: 17,
        totalRevenue: money('1000'),
        totalDuration: 0,
      },
      productSeries: [],
    },
    completedSeries: [],
    loyaltySeries: [],
    occupancy: {
      timezone: 'Europe/Minsk',
      slotIntervalMinutes: 15,
      result: {
        summary: emptyDay,
        byDay: {},
        byWeek: {},
        byMonth: {},
        byHour: {},
        byHourOfWeek: {},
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
        newVisits: 3,
        returningVisits: 11,
        activeClients: 14,
        revenue: money('1000'),
      },
      series: [],
    },
  },
  lostRevenue: money('120'),
};

function setup(
  options: {
    hours?: Record<string, { day: object | null; closed: boolean }>;
    shifts?: object[];
    wanted?: boolean;
    grants?: object;
  } = {},
) {
  const open = { day: {}, closed: false };
  const buckets = new DashboardBucketFactory();
  const factory = new AnalyticsOverviewFactory(
    buckets,
    new AnalyticsKpiFactory(buckets),
  );
  const overview = { read: vi.fn(async () => report) };
  const bookings = {
    daySummary: vi.fn(async () => ({
      statusCounts: [
        { status: BookingStatus.CONFIRMED, count: 9 },
        { status: BookingStatus.PENDING, count: 2 },
        { status: BookingStatus.CANCELLED, count: 4 },
        { status: BookingStatus.NO_SHOW, count: 1 },
      ],
    })),
  };
  const builder = new StaffDaySummaryCardBuilder(
    { registerBuilder: vi.fn() } as never,
    {
      principal: async () => ({
        sub: 'irina',
        permissions: {
          'L:loc': options.grants ?? {
            [Claim.BOOKING]: PermissionAccess.READ_WRITE,
          },
        },
      }),
      wanting: async (userIds: string[]) =>
        options.wanted === false ? [] : userIds,
    } as never,
    {
      find: async () => ({ id: 'loc', name: 'Центр' }),
      brandName: async () => 'Локон',
    } as never,
    overview as never,
    factory,
    bookings as never,
    { calendarLoad: async () => ({ days: [{ loadPercent: 64 }] }) } as never,
    {
      read: async () => ({}),
      byDate: (_hours: object, day: string) => [
        { date: day, ...(options.hours?.[day] ?? open) },
      ],
    } as never,
    { effectiveShifts: async () => options.shifts ?? [] } as never,
  );
  const cabinet = new AnalyticsOverviewController(
    overview as never,
    factory,
    {} as never,
  );
  return { builder, overview, bookings, cabinet };
}

describe('StaffDaySummaryCardBuilder', () => {
  it('the numbers are those «Обзор» of the cabinet shows for the day', async () => {
    const { builder, overview, cabinet } = setup();
    const { data } = (await builder.build(card, 'irina', NOW))!;
    const request = {
      period: DashboardPeriod.CUSTOM,
      from: DAY,
      to: DAY,
      compareWithPrevious: false,
    };
    expect(overview.read).toHaveBeenCalledWith('loc', request);
    const { responseValue } = await cabinet.read('loc', request);
    const { kpis, bookings } = responseValue!;
    expect(data).toMatchObject({
      day: DAY,
      brand: 'Локон',
      location: { id: 'loc', name: 'Центр' },
      visits: kpis.visits.value,
      cancelled: bookings.cancelled,
      newClients: 3,
      canInvite: false,
    });
    expect(kpis.revenue.value).toBe(1240);
    expect(data.revenue.replace(/\s/g, ' ')).toBe('1 240,00 BYN');
    expect(data).toMatchObject({ visits: 14, cancelled: 2 });
  });

  it('tomorrow: bookings that take place, the load and the open requests', async () => {
    const { builder, bookings } = setup();
    const { data } = (await builder.build(card, 'irina', NOW))!;
    expect(data.tomorrow).toEqual({
      bookings: 11,
      loadPercent: 64,
      requests: 2,
    });
    expect(bookings.daySummary).toHaveBeenCalledWith('loc', {
      startDateFrom: TOMORROW,
      startDateTo: TOMORROW,
    });
  });

  it.each([
    ['reads bookings', { [Claim.BOOKING]: PermissionAccess.READ }],
    [
      'answers only for themselves',
      { [Claim.BOOKING_OWN]: PermissionAccess.READ_WRITE },
    ],
  ])('someone who %s is not told of open requests', async (_name, grants) => {
    const { data } = (await setup({ grants }).builder.build(
      card,
      'irina',
      NOW,
    ))!;
    expect(data.tomorrow).toMatchObject({ bookings: 11, requests: 0 });
  });

  it('closed tomorrow: no line about it', async () => {
    const { builder } = setup({
      hours: { [TOMORROW]: { day: null, closed: true } },
    });
    const { data } = (await builder.build(card, 'irina', NOW))!;
    expect(data.tomorrow).toBeNull();
  });

  it('nothing comes for a day the location is closed or when the message is off', async () => {
    const day = { day: null, closed: false };
    await expect(
      setup({ hours: { [DAY]: day } }).builder.build(card, 'irina', NOW),
    ).resolves.toBeNull();
    // No hours that weekday, but somebody works.
    await expect(
      setup({ hours: { [DAY]: day }, shifts: [{}] }).builder.build(
        card,
        'irina',
        NOW,
      ),
    ).resolves.not.toBeNull();
    await expect(
      setup({ wanted: false }).builder.build(card, 'irina', NOW),
    ).resolves.toBeNull();
  });
});
