import { customTimeTimingsStub } from '../../bookings/testing/custom-time-timings.stub.js';
import { CalendarViewFacade } from './calendar-view.facade.js';

describe('CalendarViewFacade', () => {
  const calendar = {
    getCalendar: vi.fn(),
    expandBlockIntervals: vi.fn(),
    getManualAvailableSlots: vi.fn(),
    getManualRescheduleSlots: vi.fn(),
  };
  const bookings = {
    listForCalendar: vi.fn(),
    visitsOverlapping: vi.fn(),
    resolveForReschedule: vi.fn(),
  };
  const location = {
    getLocale: vi.fn().mockResolvedValue({
      timezone: 'Europe/Minsk',
      currency: 'BYN',
    }),
  };
  const groupSessions = {
    listScheduled: vi.fn().mockResolvedValue([]),
    waiting: vi.fn().mockResolvedValue(new Map()),
  };
  const occupancy = { sessionSeats: vi.fn().mockResolvedValue(new Map()) };
  const session = (id: string) => ({
    id,
    staffId: 'anna',
    staffName: 'Анна',
    serviceTitle: 'Хатха-йога',
    startAt: new Date('2026-10-01T16:00:00Z'),
    endAt: new Date('2026-10-01T17:00:00Z'),
    seats: 12,
    seriesId: null,
    version: 1,
  });
  const service = new CalendarViewFacade(
    calendar as never,
    bookings as never,
    location as never,
    customTimeTimingsStub(),
    groupSessions as never,
    occupancy as never,
  );

  beforeEach(() => vi.clearAllMocks());

  it('gives the calendar visits and sessions of the range, one read of each with their seats', async () => {
    bookings.listForCalendar.mockResolvedValue([]);
    groupSessions.listScheduled.mockResolvedValueOnce([
      session('full'),
      session('empty'),
    ]);
    occupancy.sessionSeats.mockResolvedValueOnce(
      new Map([['full', { bookings: 5, seats: 8, abonementBookings: 0 }]]),
    );
    calendar.getCalendar.mockResolvedValue({ events: [] });
    const dto = { from: '2026-10-01', to: '2026-10-02' };

    await service.getCalendar('location-1', dto);

    expect(bookings.listForCalendar).toHaveBeenCalledWith(
      'location-1',
      new Date('2026-09-30T21:00:00.000Z'),
      new Date('2026-10-02T21:00:00.000Z'),
      undefined,
    );
    expect(groupSessions.listScheduled).toHaveBeenCalledExactlyOnceWith(
      'location-1',
      [
        {
          staffId: null,
          startAt: new Date('2026-09-30T21:00:00.000Z'),
          endAt: new Date('2026-10-02T21:00:00.000Z'),
        },
      ],
    );
    expect(occupancy.sessionSeats).toHaveBeenCalledExactlyOnceWith([
      'full',
      'empty',
    ]);
    expect(calendar.getCalendar).toHaveBeenCalledWith('location-1', dto, {
      bookings: [],
      sessions: [
        // Past sessions show no waitlist.
        { ...session('full'), seatsTaken: 8, waitlistCount: 0 },
        { ...session('empty'), seatsTaken: 0, waitlistCount: 0 },
      ],
    });
  });

  it('counts the guests waiting for a coming session', async () => {
    bookings.listForCalendar.mockResolvedValue([]);
    const coming = {
      ...session('full'),
      startAt: new Date(Date.now() + 86_400_000),
    };
    groupSessions.listScheduled.mockResolvedValueOnce([coming]);
    occupancy.sessionSeats.mockResolvedValueOnce(new Map());
    groupSessions.waiting.mockResolvedValueOnce(
      new Map([['full', { entries: 3, seats: 4 }]]),
    );
    calendar.getCalendar.mockResolvedValue({ events: [] });

    await service.getCalendar('location-1', {
      from: '2026-10-01',
      to: '2026-10-02',
    });

    expect(groupSessions.waiting).toHaveBeenCalledExactlyOnceWith(['full']);
    expect(calendar.getCalendar).toHaveBeenCalledWith(
      'location-1',
      expect.anything(),
      expect.objectContaining({
        sessions: [{ ...coming, seatsTaken: 0, waitlistCount: 3 }],
      }),
    );
  });

  it('a block names the sessions it covers apart from the visits', async () => {
    const interval = {
      staffId: null,
      startAt: new Date('2026-10-01T00:00:00Z'),
      endAt: new Date('2026-10-02T00:00:00Z'),
    };
    calendar.expandBlockIntervals.mockResolvedValue([interval]);
    const visits = { items: [], total: 0, bookingIds: [] };
    bookings.visitsOverlapping.mockResolvedValue(visits);
    groupSessions.listScheduled.mockResolvedValueOnce(
      Array.from({ length: 25 }, (_, index) => session(`s${index}`)),
    );
    const result = await service.blockConflicts('location-1', {} as never);
    expect(groupSessions.listScheduled).toHaveBeenCalledWith('location-1', [
      interval,
    ]);
    expect(result).toMatchObject({ ...visits, sessionTotal: 25 });
    expect(result.sessions).toHaveLength(20);
  });

  it('excludes the edited booking events from manual availability', async () => {
    const items = [
      {
        id: 'item-1',
        serviceId: 'service-1',
        staffId: 'staff-1',
        calendarEventId: 'event-1',
        startAt: new Date('2026-10-01T10:00:00Z'),
        endAt: new Date('2026-10-01T11:00:00Z'),
      },
      {
        id: 'item-2',
        serviceId: 'service-2',
        staffId: 'staff-2',
        calendarEventId: 'event-2',
        startAt: new Date('2026-10-01T10:00:00Z'),
        endAt: new Date('2026-10-01T11:30:00Z'),
      },
    ];
    bookings.resolveForReschedule.mockResolvedValue({
      executionMode: 'PARALLEL',
      items,
    });
    calendar.getManualRescheduleSlots.mockResolvedValue([]);
    const dto = {
      serviceId: 'service-1',
      bookingId: 'booking-1',
      from: '2026-10-01',
      to: '2026-10-02',
    };

    await service.getManualAvailableSlots('location-1', dto);

    expect(bookings.resolveForReschedule).toHaveBeenCalledWith(
      'location-1',
      'booking-1',
      undefined,
    );
    expect(calendar.getManualRescheduleSlots).toHaveBeenCalledWith(
      'location-1',
      items.map((item) => ({ ...item, timing: null })),
      dto.from,
      dto.to,
      [],
    );
    expect(calendar.getManualAvailableSlots).not.toHaveBeenCalled();
  });

  it('replaces one saved item even when the same service occurs twice', async () => {
    const items = ['first', 'second'].map((id, index) => ({
      id,
      serviceId: 'same-service',
      staffId: `staff-${index}`,
      calendarEventId: `event-${index}`,
      startAt: new Date('2026-11-10T10:00:00Z'),
      endAt: new Date(index ? '2026-11-10T11:30:00Z' : '2026-11-10T11:00:00Z'),
    }));
    bookings.resolveForReschedule.mockResolvedValue({
      executionMode: 'PARALLEL',
      items,
    });
    const dto = {
      bookingId: 'booking',
      from: '2026-11-10',
      to: '2026-11-11',
      itemStaffAssignments: [
        { bookingItemId: 'second', staffId: 'replacement' },
      ],
    };
    await service.getManualAvailableSlots('location', dto, 'staff-0');
    expect(bookings.resolveForReschedule).toHaveBeenCalledWith(
      'location',
      'booking',
      'staff-0',
    );
    expect(calendar.getManualRescheduleSlots).toHaveBeenCalledWith(
      'location',
      [
        { ...items[0], timing: null },
        { ...items[1], staffId: 'replacement', timing: null },
      ],
      dto.from,
      dto.to,
      [],
    );
    expect(items[1].staffId).toBe('staff-1');
    expect(calendar.getManualAvailableSlots).not.toHaveBeenCalled();
  });

  it.each([
    {
      change: { bookingId: undefined },
      errorCode: 'BOOKING_STAFF_ASSIGNMENT_INVALID',
    },
    {
      change: { staffAssignments: [{ serviceId: 'a', staffId: 'x' }] },
      errorCode: 'BOOKING_STAFF_ASSIGNMENT_CONFLICT',
    },
    {
      change: { staffId: 'x', itemStaffAssignments: undefined },
      errorCode: 'BOOKING_STAFF_ASSIGNMENT_INVALID',
    },
    {
      change: {
        itemStaffAssignments: [{ bookingItemId: 'foreign', staffId: 'x' }],
      },
      errorCode: 'BOOKING_STAFF_ASSIGNMENT_INVALID',
    },
    {
      change: {
        itemStaffAssignments: [
          { bookingItemId: 'first', staffId: 'x' },
          { bookingItemId: 'first', staffId: 'y' },
        ],
      },
      errorCode: 'BOOKING_STAFF_ASSIGNMENT_INVALID',
    },
  ])(
    'rejects invalid item constraints before slot calculation: %j',
    async ({ change, errorCode }) => {
      bookings.resolveForReschedule.mockResolvedValue({
        items: [
          { id: 'first', serviceId: 'a', stage: 0, clientShare: true },
          { id: 'second', serviceId: 'b', stage: 0, clientShare: true },
        ],
      });
      await expect(
        service.getManualAvailableSlots('location', {
          bookingId: 'booking',
          from: '2026-11-10',
          to: '2026-11-11',
          itemStaffAssignments: [{ bookingItemId: 'first', staffId: 'x' }],
          ...change,
        }),
      ).rejects.toMatchObject({ errorCode });
      expect(calendar.getManualRescheduleSlots).not.toHaveBeenCalled();
      expect(calendar.getManualAvailableSlots).not.toHaveBeenCalled();
    },
  );
});
