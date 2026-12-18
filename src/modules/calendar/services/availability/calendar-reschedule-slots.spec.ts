import { CalendarEventRepeatType } from '@prisma/client';
import { availabilityServiceOf } from '../../testing/availability-service.testing.js';

function setup(parallel = false) {
  const first = {
    id: 'item-1',
    serviceId: 'haircut',
    staffId: 'anna',
    startAt: new Date('2026-10-28T10:00:00Z'),
    endAt: new Date('2026-10-28T10:30:00Z'),
    timing: null,
  };
  const items = [
    first,
    {
      id: 'item-2',
      serviceId: 'coloring',
      staffId: 'boris',
      startAt: new Date(
        parallel ? '2026-10-28T10:00:00Z' : '2026-10-28T10:30:00Z',
      ),
      endAt: new Date('2026-10-28T11:00:00Z'),
      timing: null,
    },
  ];
  const shifts = ['anna', 'boris'].map((staffId) => ({
    staffId,
    date: '2026-10-29',
    startMinute: 540,
    endMinute: 720,
  }));
  const staff = {
    resolveStaffForService: vi.fn().mockResolvedValue([{ id: 'active' }]),
  };
  const schedule = { effectiveShifts: vi.fn().mockResolvedValue(shifts) };
  const db = {
    calendarEvent: {
      findMany: vi.fn().mockResolvedValue([
        {
          staffId: 'boris',
          startDateTime: new Date('2026-10-29T10:00:00Z'),
          endDateTime: new Date('2026-10-29T10:30:00Z'),
          repeatType: CalendarEventRepeatType.NONE,
          cancelledOccurrences: [],
        },
      ]),
    },
  };
  const location = {
    timezone: 'UTC',
    advanceBookingWindowDays: 7,
    slotIntervalMinutes: 30,
    minimumBookingNoticeMinutes: 60,
  };
  const locations = { getBookingSettings: vi.fn().mockResolvedValue(location) };
  const occupancy = { listBooked: vi.fn().mockResolvedValue([]) };
  const service = availabilityServiceOf({
    db,
    staff,
    schedule,
    locations,
    occupancy,
  });
  return { service, items, db, staff, schedule, location, occupancy };
}

describe('Available times for an existing booking', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-26T08:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('keeps sequential offsets and checks each assigned staff member at the right time', async () => {
    const { service, items, occupancy } = setup();
    const days = await service.getRescheduleSlots(
      'location',
      items,
      '2026-10-29',
      '2026-10-29',
    );
    expect(days).toEqual([
      {
        date: '2026-10-29',
        slots: [
          { time: '09:00' },
          { time: '10:00' },
          { time: '10:30' },
          { time: '11:00' },
        ],
      },
    ]);
    // The visit's own items do not block its move.
    expect(occupancy.listBooked.mock.calls[0][0].excludeItemIds).toEqual([
      'item-1',
      'item-2',
    ]);
  });

  it('preserves parallel starts and different durations', async () => {
    const { service, items } = setup(true);
    const days = await service.getRescheduleSlots(
      'location',
      items,
      '2026-10-29',
      '2026-10-29',
    );
    expect(days[0].slots).toEqual([
      { time: '09:00' },
      { time: '10:30' },
      { time: '11:00' },
    ]);
  });

  it('respects minimum notice across midnight', async () => {
    const { service, items, location } = setup();
    location.minimumBookingNoticeMinutes = 11 * 60;
    vi.setSystemTime(new Date('2026-10-28T23:00:00Z'));
    const days = await service.getRescheduleSlots(
      'location',
      items,
      '2026-10-29',
      '2026-10-29',
    );
    expect(days[0].slots).toEqual([
      { time: '10:00' },
      { time: '10:30' },
      { time: '11:00' },
    ]);
  });

  it('does not offer dates beyond the advance window or run unbounded queries', async () => {
    const { service, items, db } = setup();
    await expect(
      service.getRescheduleSlots('location', items, '2026-11-02', '2026-11-02'),
    ).resolves.toEqual([]);
    expect(db.calendarEvent.findMany).not.toHaveBeenCalled();
    await expect(
      service.getRescheduleSlots('location', items, '2026-10-26', '2027-01-01'),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_RANGE_TOO_LONG' });
  });

  it('lets staff move a saved team outside public notice and advance limits', async () => {
    const { service, items, location } = setup(true);
    location.advanceBookingWindowDays = 1;
    location.minimumBookingNoticeMinutes = 7 * 24 * 60;
    await expect(
      service.getRescheduleSlots('location', items, '2026-10-29', '2026-10-29'),
    ).resolves.toEqual([]);
    const days = await service.getManualRescheduleSlots(
      'location',
      items,
      '2026-10-29',
      '2026-10-29',
    );
    expect(days[0].slots).toEqual([
      { time: '09:00' },
      { time: '10:30' },
      { time: '11:00' },
    ]);
    await expect(
      service.getManualRescheduleSlots(
        'location',
        items,
        '2026-10-26',
        '2027-01-01',
      ),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_RANGE_TOO_LONG' });
  });

  it('does not offer times when any assigned staff member has no shift', async () => {
    const { service, items, schedule } = setup();
    schedule.effectiveShifts.mockResolvedValue([]);
    await expect(
      service.getRescheduleSlots('location', items, '2026-10-29', '2026-10-29'),
    ).resolves.toEqual([]);
  });

  it('does not offer slots for overlapping items assigned to the same staff', async () => {
    const { service, items } = setup(true);
    items[1].staffId = items[0].staffId;
    await expect(
      service.getRescheduleSlots('location', items, '2026-10-29', '2026-10-29'),
    ).resolves.toEqual([]);
  });

  it('does not offer slots when assigned staff no longer perform the service', async () => {
    const { service, items, staff, db } = setup();
    staff.resolveStaffForService.mockResolvedValue([]);
    await expect(
      service.getRescheduleSlots('location', items, '2026-10-29', '2026-10-29'),
    ).resolves.toEqual([]);
    expect(db.calendarEvent.findMany).not.toHaveBeenCalled();
  });
});
