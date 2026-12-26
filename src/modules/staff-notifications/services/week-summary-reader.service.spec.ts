import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { BookingStatus } from '../../bookings/enums/booking-status.enum.js';
import { WeekSummaryReader } from './week-summary-reader.service.js';

const D = MoneyUtils.decimal;

it('reads the past week and what is booked for the current one', async () => {
  const load = { capacityMinutes: 600, bookedMinutes: 300 };
  const overview = {
    read: vi.fn(async () => ({
      current: {
        revenue: {
          total: D(500),
          visits: 10,
          bookingSnapshot: {
            byStatus: new Map([[BookingStatus.CANCELLED, { count: 3 }]]),
          },
        },
        occupancy: { result: { summary: load } },
        cohort: { summary: { newVisits: 4 } },
      },
      previous: undefined,
    })),
  };
  const daySummary = vi.fn(async () => ({
    statusCounts: [
      { status: BookingStatus.CONFIRMED, count: 7 },
      { status: BookingStatus.PENDING, count: 2 },
      { status: BookingStatus.CANCELLED, count: 5 },
      { status: BookingStatus.NO_SHOW, count: 1 },
    ],
  }));
  const calculateRange = vi.fn(async () => ({ result: { summary: load } }));
  const row = (staffId: string, revenue: number) => ({
    staffId,
    current: { revenue: D(revenue) },
  });
  const reader = new WeekSummaryReader(
    overview as never,
    {
      get: async () => ({
        rows: [row('anna', 100), row('olga', 300), row('new', 0), row('room', 90)],
      }),
    } as never,
    {
      // A room is not a person: its name does not come back.
      namesInLocations: async () =>
        new Map([
          ['anna', 'Анна'],
          ['olga', 'Ольга'],
          ['new', 'Новая'],
        ]),
    } as never,
    { daySummary } as never,
    { calculateRange } as never,
  );
  const week = await reader.read(
    {
      id: 'center',
      name: 'Центр',
      currency: 'BYN',
      businessType: null,
      personTerm: null,
      resourceTerm: null,
    } as never,
    '2026-12-21',
  );
  expect(overview.read).toHaveBeenCalledWith(
    'center',
    expect.objectContaining({ from: '2026-12-14', to: '2026-12-20' }),
  );
  expect(daySummary).toHaveBeenCalledWith('center', {
    startDateFrom: '2026-12-21',
    startDateTo: '2026-12-27',
  });
  expect(calculateRange).toHaveBeenCalledWith(
    'center',
    '2026-12-21',
    '2026-12-27',
  );
  expect(week).toMatchObject({
    visits: 10,
    previous: null,
    cancelled: 3,
    noShow: 0,
    newClients: 4,
    ahead: { bookings: 9 },
  });
  expect(week.staff.map(({ name }) => name)).toEqual(['Ольга', 'Анна']);
});
