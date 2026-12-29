import { BookingVisibility, GroupSessionStatus } from '@prisma/client';
import { testDb } from '../../../../shared/database/transactions/testing/test-database.js';
import { GroupWaitlistFacade } from '../../../group-sessions/group-waitlist.facade.js';
import { seatsAvailability } from '../../../group-sessions/rules/seats.rules.js';
import { PricingRuleEntry } from '../../../pricing/engine/interfaces/pricing-rule-entry.interface.js';
import {
  pricingSnapshot,
  promotionRule,
} from '../../../pricing/engine/testing/pricing-snapshot.factory.js';
import { pricingContextStub } from '../../../pricing/testing/pricing-context.stub.js';
import { createPricingFacadeStub } from '../../../pricing/testing/pricing-facade.stub.js';
import { BookingMovePricing } from '../booking-move-pricing.service.js';
import { PublicGroupSessionsService } from './public-group-sessions.service.js';

const NOW = new Date('2026-12-10T09:00:00Z');

const session = (id: string, startAt: string, extra: object = {}) => ({
  id,
  locationId: 'location-1',
  serviceId: 'yoga',
  staffId: 'anna',
  staffName: 'Анна',
  status: GroupSessionStatus.SCHEDULED,
  openedAt: new Date('2026-12-01T00:00:00Z'),
  startAt: new Date(startAt),
  endAt: new Date(new Date(startAt).getTime() + 60 * 60_000),
  seats: 3,
  ...extra,
});

function setup(
  options: {
    listed?: object[];
    taken?: Record<string, number>;
    waiting?: Record<string, number>;
    settings?: object;
    rules?: PricingRuleEntry[];
  } = {},
) {
  const settings = {
    timezone: 'Europe/Minsk',
    bookingVisibility: BookingVisibility.PUBLIC,
    features: ['GROUPS'],
    advanceBookingWindowDays: 14,
    minimumBookingNoticeMinutes: 60,
    waitlistCutoffMinutes: 120,
    ...options.settings,
  };
  const sessions = {
    listOpened: vi.fn(async () => options.listed ?? []),
  };
  const occupancy = {
    read: vi.fn(
      async (rows: { id: string; seats: number }[]) =>
        new Map(
          rows.map((row) => {
            const taken = options.taken?.[row.id] ?? 0;
            return [
              row.id,
              seatsAvailability({
                seats: row.seats,
                taken,
                waiting: options.waiting?.[row.id] ?? 0,
                cutoffPassed: false,
              }),
            ];
          }),
        ),
    ),
  };
  const locations = { getBookingSettings: vi.fn(async () => settings) };
  const pricing = createPricingFacadeStub(
    pricingSnapshot({
      services: { yoga: 2500 },
      bundles: [],
      rules: options.rules,
    }),
    pricingContextStub(),
  );
  const open = vi.spyOn(pricing, 'open');
  const waitlists = new GroupWaitlistFacade(testDb(), {} as never, {} as never);
  const service = new PublicGroupSessionsService(
    sessions as never,
    occupancy as never,
    locations as never,
    pricing,
    new BookingMovePricing(pricing, locations as never),
    waitlists,
  );
  return { service, sessions, occupancy, open };
}

describe('PublicGroupSessionsService', () => {
  it('lists sessions by local day with the price of a seat and the seats left', async () => {
    const { service, sessions } = setup({
      listed: [
        session('a', '2026-12-11T16:00:00Z'),
        // 00:30 of the next day in Minsk.
        session('b', '2026-12-11T21:30:00Z'),
      ],
      taken: { a: 1, b: 3 },
    });
    const days = await service.list('location-1', {}, NOW);
    expect(days.map(({ date }) => date)).toEqual(['2026-12-11', '2026-12-12']);
    expect(days[0].sessions[0]).toMatchObject({
      id: 'a',
      staffName: 'Анна',
      time: '19:00',
      endTime: '20:00',
      seatsLeft: 2,
      listPrice: null,
    });
    expect(days[0].sessions[0].price.toFixed(2)).toBe('25.00');
    expect(days[1].sessions[0]).toMatchObject({
      time: '00:30',
      seatsLeft: 0,
      // A full session takes guests into its waitlist until the cutoff.
      waitlistUntil: new Date('2026-12-11T19:30:00Z'),
    });
    expect(days[0].sessions[0].waitlistUntil).toBeNull();
    // The page is whole local days.
    expect(sessions.listOpened).toHaveBeenCalledWith(
      expect.objectContaining({
        startAt: new Date('2026-12-09T21:00:00Z'),
        endAt: new Date('2026-12-23T21:00:00Z'),
      }),
    );
  });

  it('leaves out a session inside the shortest notice and a service off sale', async () => {
    const { service } = setup({
      listed: [
        session('soon', '2026-12-10T09:30:00Z'),
        session('off', '2026-12-11T10:00:00Z', { serviceId: 'gone' }),
        session('ok', '2026-12-11T12:00:00Z'),
      ],
    });
    const days = await service.list('location-1', {}, NOW);
    expect(days.flatMap((day) => day.sessions.map(({ id }) => id))).toEqual([
      'ok',
    ]);
    expect(await service.days('location-1', {}, NOW)).toEqual([
      { date: '2026-12-11', hasSeats: true },
    ]);
  });

  it('shows the old price of a promotion', async () => {
    const { service } = setup({
      listed: [session('a', '2026-12-11T16:00:00Z')],
      rules: [promotionRule('sale', { value: 2000 })],
    });
    const [day] = await service.list('location-1', {}, NOW);
    expect(day.sessions[0].price.toFixed(2)).toBe('20.00');
    expect(day.sessions[0].listPrice?.toFixed(2)).toBe('25.00');
    expect(day.sessions[0].promotionId).toBe('sale');
  });

  it('keeps free seats for the waitlist', async () => {
    const { service } = setup({
      listed: [session('a', '2026-12-11T16:00:00Z')],
      taken: { a: 1 },
      waiting: { a: 2 },
    });
    const [day] = await service.list('location-1', {}, NOW);
    expect(day.sessions[0]).toMatchObject({ seatsLeft: 0 });
    expect(day.sessions[0].waitlistUntil).not.toBeNull();
  });

  it('marks a day with only full sessions', async () => {
    const { service } = setup({
      listed: [
        session('a', '2026-12-11T10:00:00Z'),
        session('b', '2026-12-11T12:00:00Z'),
        session('c', '2026-12-12T10:00:00Z'),
      ],
      taken: { b: 3, c: 4 },
    });
    expect(await service.days('location-1', {}, NOW)).toEqual([
      { date: '2026-12-11', hasSeats: true },
      { date: '2026-12-12', hasSeats: false },
    ]);
  });

  it('reads once for any number of sessions', async () => {
    const { service, sessions, occupancy, open } = setup({
      listed: Array.from({ length: 40 }, (_, index) =>
        session(`s${index}`, `2026-12-${11 + (index % 10)}T10:00:00Z`),
      ),
    });
    await service.list('location-1', {}, NOW);
    expect(sessions.listOpened).toHaveBeenCalledTimes(1);
    expect(occupancy.read).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('is empty without group sessions in the location and closed with private booking', async () => {
    const without = setup({ settings: { features: [] } });
    expect(await without.service.list('location-1', {}, NOW)).toEqual([]);
    expect(await without.service.days('location-1', {}, NOW)).toEqual([]);
    expect(without.sessions.listOpened).not.toHaveBeenCalled();
    const closed = setup({
      settings: { bookingVisibility: BookingVisibility.PRIVATE },
    });
    await expect(
      closed.service.list('location-1', {}, NOW),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_NOT_AVAILABLE' });
  });
});
