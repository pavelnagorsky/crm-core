import { BookingVisibility, CalendarEventRepeatType } from '@prisma/client';
import { availabilityServiceOf } from '../../testing/availability-service.testing.js';

const TODAY = '2026-11-10';

function setup(
  settings: Partial<{
    bookingVisibility: BookingVisibility;
    minimumBookingNoticeMinutes: number;
    advanceBookingWindowDays: number;
  }> = {},
) {
  const shifts = ['anna', 'boris'].map((staffId) => ({
    staffId,
    date: new Date(TODAY),
    startTime: new Date('1970-01-01T09:00:00Z'),
    endTime: new Date('1970-01-01T12:00:00Z'),
  }));
  const directory = vi.fn().mockResolvedValue(
    ['anna', 'boris'].map((id) => ({
      id,
      onlineBooking: true,
      staffServices: [{ serviceId: 'cut' }],
    })),
  );
  const staff = {
    listActiveWithServices: directory,
    listOnlineWithServices: directory,
    listShiftsForAvailability: vi.fn().mockResolvedValue(shifts),
  };
  const db = {
    calendarEvent: {
      findMany: vi.fn().mockResolvedValue([
        {
          staffId: 'boris',
          startDateTime: new Date(`${TODAY}T10:00:00Z`),
          endDateTime: new Date(`${TODAY}T11:00:00Z`),
          repeatType: CalendarEventRepeatType.NONE,
          cancelledOccurrences: [],
        },
      ]),
    },
  };
  const locations = {
    getBookingSettings: vi.fn().mockResolvedValue({
      timezone: 'UTC',
      bookingVisibility: BookingVisibility.PUBLIC,
      advanceBookingWindowDays: 1,
      slotIntervalMinutes: 60,
      minimumBookingNoticeMinutes: 0,
      ...settings,
    }),
  };
  const catalog = {
    resolveServicesForAvailability: vi
      .fn()
      .mockResolvedValue([
        { id: 'cut', durationMinutes: 60, bufferMinutes: 0 },
      ]),
  };
  const occupancy = { listBooked: vi.fn().mockResolvedValue([]) };
  const service = availabilityServiceOf({
    db,
    staff,
    locations,
    catalog,
    occupancy,
  });
  return { service, staff, occupancy, locations };
}

describe('CalendarAvailabilityService.getPublicSlotOffers', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T08:00:00Z`));
  });
  afterEach(() => vi.useRealTimers());

  it('lists the free candidate staff of the item at every slot', async () => {
    const { service } = setup();

    const offers = await service.getPublicSlotOffers('location-1', {
      serviceId: 'cut',
    });

    expect(offers.items).toEqual([{ serviceId: 'cut', durationMinutes: 60 }]);
    expect(offers.executionMode).toBe('SEQUENTIAL');
    expect(offers.days).toEqual([
      {
        date: TODAY,
        slots: [
          { time: '09:00', freeStaffIds: [['anna', 'boris']] },
          // Boris has a block from 10:00 to 11:00.
          { time: '10:00', freeStaffIds: [['anna']] },
          { time: '11:00', freeStaffIds: [['anna', 'boris']] },
        ],
      },
    ]);
  });

  it('keeps the minimum booking notice', async () => {
    const { service } = setup({ minimumBookingNoticeMinutes: 120 });

    const offers = await service.getPublicSlotOffers('location-1', {
      serviceId: 'cut',
    });

    expect(offers.days[0].slots.map((slot) => slot.time)).toEqual([
      '10:00',
      '11:00',
    ]);
  });

  it('keeps the online booking visibility check', async () => {
    const { service } = setup({ bookingVisibility: BookingVisibility.PRIVATE });

    await expect(
      service.getPublicSlotOffers('location-1', { serviceId: 'cut' }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_NOT_AVAILABLE' });
  });

  it('offers the same starts as the manual list for the same day', async () => {
    const { service } = setup();

    const offers = await service.getPublicSlotOffers('location-1', {
      serviceId: 'cut',
    });
    const manual = await service.getManualAvailableSlots('location-1', {
      serviceId: 'cut',
      from: TODAY,
      to: TODAY,
    });

    expect(
      offers.days.map((day) => ({
        date: day.date,
        slots: day.slots.map(({ time }) => ({ time })),
      })),
    ).toEqual(manual);
  });
});

describe('CalendarAvailabilityService public pages and days', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(`${TODAY}T08:00:00Z`));
  });
  afterEach(() => vi.useRealTimers());

  it('reads the first 14 days of the window without from and to', async () => {
    const { service, staff } = setup({ advanceBookingWindowDays: 90 });

    await service.getPublicSlotOffers('location-1', { serviceId: 'cut' });

    const [, , from, to] = staff.listShiftsForAvailability.mock.calls[0];
    expect([from, to]).toEqual([
      new Date('2026-11-10T00:00:00Z'),
      new Date('2026-11-23T00:00:00Z'),
    ]);
  });

  it('clamps a page to the advance-booking window', async () => {
    const { service, staff } = setup({ advanceBookingWindowDays: 20 });

    await service.getPublicSlotOffers(
      'location-1',
      { serviceId: 'cut' },
      { from: '2026-11-01', to: '2026-12-01' },
    );
    const [, , from, to] = staff.listShiftsForAvailability.mock.calls[0];
    expect([from, to]).toEqual([
      new Date('2026-11-10T00:00:00Z'),
      new Date('2026-11-29T00:00:00Z'),
    ]);

    staff.listShiftsForAvailability.mockClear();
    const outside = await service.getPublicSlotOffers(
      'location-1',
      { serviceId: 'cut' },
      { from: '2026-12-01', to: '2026-12-05' },
    );
    expect(outside.days).toEqual([]);
    expect(staff.listShiftsForAvailability).not.toHaveBeenCalled();
  });

  it('lists the days with time, without a fully booked day', async () => {
    const { service, occupancy } = setup();
    expect(
      await service.getPublicAvailableDays('location-1', { serviceId: 'cut' }),
    ).toEqual([TODAY]);

    // Anna has visits all morning; Boris is blocked 10-11 and booked the rest.
    occupancy.listBooked.mockResolvedValue([
      {
        id: 'item-1',
        staffId: 'anna',
        startAt: new Date(`${TODAY}T09:00:00Z`),
        endAt: new Date(`${TODAY}T12:00:00Z`),
      },
      {
        id: 'item-2',
        staffId: 'boris',
        startAt: new Date(`${TODAY}T09:00:00Z`),
        endAt: new Date(`${TODAY}T10:00:00Z`),
      },
      {
        id: 'item-3',
        staffId: 'boris',
        startAt: new Date(`${TODAY}T11:00:00Z`),
        endAt: new Date(`${TODAY}T12:00:00Z`),
      },
    ]);
    expect(
      await service.getPublicAvailableDays('location-1', { serviceId: 'cut' }),
    ).toEqual([]);
  });
});
