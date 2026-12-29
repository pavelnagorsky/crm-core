import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { booking, NOW, place, visit } from '../testing/fixtures.js';
import { BotFreeTime } from './bot-free-time.service.js';

describe('BotFreeTime', () => {
  const calendar = { getPublicSlotOffers: vi.fn() };
  const slots = { getSlots: vi.fn() };
  const sessions = { list: vi.fn() };
  const bookings = { availableSlots: vi.fn(), availableSessions: vi.fn() };
  const catalog = { loadForBooking: vi.fn() };
  const performers = { shown: vi.fn() };
  const locations = { getBookingSettings: vi.fn() };
  const free = new BotFreeTime(
    calendar as never,
    slots as never,
    sessions as never,
    bookings as never,
    catalog as never,
    performers as never,
    locations as never,
  );
  const slot = (time: string) => ({
    time,
    price: MoneyUtils.decimal(45),
    staffIds: ['olga'],
  });

  beforeEach(() => {
    vi.resetAllMocks();
    locations.getBookingSettings.mockResolvedValue({
      advanceBookingWindowDays: 365,
    });
    catalog.loadForBooking.mockResolvedValue({
      services: [{ id: 'svc', kind: 'INDIVIDUAL' }],
    });
    performers.shown.mockResolvedValue([
      { id: 'olga', name: 'Ольга', kind: 'PERSON' },
    ]);
  });

  it('reads the whole window once and prices one day', async () => {
    calendar.getPublicSlotOffers.mockResolvedValue({
      days: [
        { date: '2027-03-01', slots: [{ time: '10:00' }] },
        { date: '2027-03-02', slots: [{ time: '18:00' }] },
      ],
    });
    slots.getSlots.mockResolvedValue([
      { date: '2027-03-02', slots: [slot('10:00'), slot('18:00')] },
    ]);
    await expect(
      free.find(place(), visit(), { after: 17 * 60 }, NOW),
    ).resolves.toEqual({
      date: '2027-03-02',
      times: [
        {
          time: '18:00',
          price: '45.00',
          staffIds: ['olga'],
          staffNames: ['Ольга'],
          session: null,
        },
      ],
      hasMore: false,
      others: { earlier: null, next: [], later: null },
    });
    expect(calendar.getPublicSlotOffers).toHaveBeenCalledExactlyOnceWith(
      'loc',
      expect.objectContaining({ serviceIds: ['svc'] }),
      { from: '2026-12-30', to: '2027-12-29' },
    );
    expect(slots.getSlots).toHaveBeenCalledExactlyOnceWith(
      'loc',
      expect.objectContaining({ from: '2027-03-02', to: '2027-03-02' }),
    );
  });

  it('names the other days with the same hours', async () => {
    const evening = [{ time: '10:00' }, { time: '18:00' }];
    calendar.getPublicSlotOffers.mockResolvedValue({
      days: [
        { date: '2027-01-01', slots: evening },
        { date: '2027-01-02', slots: evening },
        { date: '2027-01-03', slots: [{ time: '10:00' }] },
        { date: '2027-01-04', slots: evening },
      ],
    });
    slots.getSlots.mockResolvedValue([
      {
        date: '2027-01-02',
        slots: [
          '17:00',
          '17:30',
          '18:00',
          '18:30',
          '19:00',
          '19:30',
          '20:00',
        ].map(slot),
      },
    ]);
    const wish = { from: '2027-01-02', only: true, after: 17 * 60 };
    await expect(free.find(place(), visit(), wish, NOW)).resolves.toMatchObject(
      {
        date: '2027-01-02',
        hasMore: true,
        others: { earlier: '2027-01-01', next: ['2027-01-04'], later: null },
      },
    );
    const day = await free.find(
      place(),
      visit(),
      { ...wish, whole: true },
      NOW,
    );
    expect(day?.times).toHaveLength(7);
    expect(day?.hasMore).toBe(false);
  });

  it('prices nothing when nothing is free', async () => {
    calendar.getPublicSlotOffers.mockResolvedValue({ days: [] });
    await expect(free.find(place(), visit(), {}, NOW)).resolves.toBeNull();
    expect(slots.getSlots).not.toHaveBeenCalled();
  });

  it('does not look outside the booking window', async () => {
    for (const wish of [
      { from: '2028-01-01' },
      { from: '2026-12-29', only: true },
    ])
      await expect(free.find(place(), visit(), wish, NOW)).resolves.toBeNull();
    expect(calendar.getPublicSlotOffers).not.toHaveBeenCalled();
  });

  it('leaves out full classes and names the page hides', async () => {
    catalog.loadForBooking.mockResolvedValue({
      services: [{ id: 'svc', kind: 'GROUP' }],
    });
    const session = { price: MoneyUtils.decimal(20), staffId: 'olga' };
    sessions.list.mockResolvedValue([
      {
        date: '2027-01-02',
        sessions: [
          { ...session, id: 'full', time: '09:00', seatsLeft: 0 },
          {
            ...session,
            id: 'open',
            time: '10:00',
            seatsLeft: 3,
            staffName: 'Ольга',
          },
        ],
      },
    ]);
    const day = await free.find(place({ showStaff: false }), visit(), {}, NOW);
    expect(day?.times).toEqual([
      expect.objectContaining({
        time: '10:00',
        staffNames: [],
        session: { id: 'open', seatsLeft: 3 },
      }),
    ]);
  });

  it('moves within the pages the calendar takes, never to the same time', async () => {
    locations.getBookingSettings.mockResolvedValue({
      advanceBookingWindowDays: 70,
    });
    bookings.availableSlots
      .mockResolvedValueOnce([{ date: '2027-01-02', slots: [slot('18:30')] }])
      .mockResolvedValueOnce([{ date: '2027-03-05', slots: [slot('12:00')] }]);
    await expect(
      free.findForMove(place(), booking(), {}, NOW),
    ).resolves.toMatchObject({ date: '2027-03-05' });
    expect(bookings.availableSlots.mock.calls.map(([, page]) => page)).toEqual([
      { from: '2026-12-30', to: '2027-03-01' },
      { from: '2027-03-02', to: '2027-03-09' },
    ]);
  });

  it('does not look for a taken day on other pages', async () => {
    bookings.availableSlots.mockResolvedValue([
      { date: '2027-01-03', slots: [slot('12:00')] },
    ]);
    await expect(
      free.findForMove(
        place(),
        booking(),
        { from: '2027-01-02', only: true },
        NOW,
      ),
    ).resolves.toBeNull();
    expect(bookings.availableSlots).toHaveBeenCalledOnce();
  });

  it('finds a day to go on to past the edge of a page', async () => {
    bookings.availableSlots
      .mockResolvedValueOnce([{ date: '2027-03-01', slots: [slot('12:00')] }])
      .mockResolvedValueOnce([{ date: '2027-03-05', slots: [slot('12:00')] }]);
    await expect(
      free.findForMove(place(), booking(), {}, NOW),
    ).resolves.toMatchObject({
      date: '2027-03-01',
      others: { next: ['2027-03-05'] },
    });
  });
});
