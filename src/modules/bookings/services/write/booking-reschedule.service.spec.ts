import { Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../../shared/database/transactions/testing/test-database.js';
import { customTimeTimingsStub } from '../../testing/custom-time-timings.stub.js';
import { booking } from '../../testing/factories/booking.factory.js';
import { BookingSlotLockService } from '../booking-slot-lock.service.js';
import { StaffDayLock } from '../../../calendar/services/availability/staff-day-lock.service.js';
import { UpdateBookingDto } from '../../dto/update-booking.dto.js';
import { BookingRescheduleService } from './booking-reschedule.service.js';

function setup() {
  const first = booking({
    item: { id: 'first', serviceId: 'a' },
  });
  const second = booking({
    item: {
      id: 'second',
      serviceId: 'b',
      staffId: 'boris',
      staffName: 'Boris',
      endAt: new Date('2026-09-24T11:30:00Z'),
    },
  });
  const old = booking({
    partySize: 1,
    bundleId: 'bundle',
    items: [first.items[0], second.items[0]],
    endAt: second.items[0].endAt,
  });
  const staff = {
    resolveStaffForService: vi.fn(async (_location, _service, id) => [{ id }]),
    findById: vi.fn(async (id) => ({ id, name: id })),
    namesByIds: vi.fn(
      async (ids: string[]) => new Map(ids.map((id) => [id, `имя ${id}`])),
    ),
  };
  const calendar = { findUnavailableSlot: vi.fn(async () => null) };
  const db = {
    $executeRaw: vi.fn(),
    bookingItem: { update: vi.fn() },
    booking: {
      update: vi.fn(async (_args: { data: Record<string, unknown> }) => old),
    },
    $transaction: vi.fn(async (callback) => callback(db)),
  };
  const location = {
    findById: vi.fn(async () => ({ timezone: 'UTC' })),
    lockActive: vi.fn(),
  };
  const service = new BookingRescheduleService(
    testDb(db),
    staff as never,
    location as never,
    {} as never,
    { lockUnchangedBooking: vi.fn() } as never,
    new StaffDayLock(),
    new BookingSlotLockService(calendar as never),
    {} as never,
    {} as never,
    { write: vi.fn() } as never,
    customTimeTimingsStub(),
    calendar as never,
  );
  /** A staff move as the booking update runs it: planned, then applied in the transaction. */
  const move = async (dto: UpdateBookingDto) => {
    const planned = await service.planMove(old, dto);
    return db.$transaction((tx: never) =>
      inTransaction(tx, () => service.applyMove(old, planned)),
    );
  };
  return { old, service, move, calendar, db, staff };
}

describe('Parallel booking rescheduling', () => {
  it('shifts the entire team with independent durations and re-checks it without its own items', async () => {
    const { old, move, calendar, db } = setup();
    const interval = await move({ startAt: '2026-11-10T12:00:00' });
    expect(
      db.bookingItem.update.mock.calls.map(([args]) => [
        args.data.staffId,
        args.data.startAt.toISOString(),
        args.data.endAt.toISOString(),
      ]),
    ).toEqual([
      ['anna', '2026-11-10T12:00:00.000Z', '2026-11-10T13:00:00.000Z'],
      ['boris', '2026-11-10T12:00:00.000Z', '2026-11-10T13:30:00.000Z'],
    ]);
    // The moved items keep their ids: the visit does not block its own move.
    expect(calendar.findUnavailableSlot).toHaveBeenCalledExactlyOnceWith(
      old.locationId,
      [
        expect.objectContaining({ id: 'first', staffId: 'anna' }),
        expect.objectContaining({ id: 'second', staffId: 'boris' }),
      ],
      'UTC',
    );
    expect(interval).toEqual({
      startAt: new Date('2026-11-10T12:00:00.000Z'),
      endAt: new Date('2026-11-10T13:30:00.000Z'),
    });
  });

  it('changes only the specified saved item and preserves all prices', async () => {
    const { old, move, db, staff } = setup();
    await move({
      staffAssignments: [{ bookingItemId: 'second', staffId: 'carol' }],
    });
    expect(
      db.bookingItem.update.mock.calls.map(([args]) => [
        args.where.id,
        args.data.staffId,
      ]),
    ).toEqual([
      ['first', 'anna'],
      ['second', 'carol'],
    ]);
    expect(staff.resolveStaffForService).toHaveBeenCalledWith(
      old.locationId,
      'b',
      'carol',
    );
    for (const [args] of db.bookingItem.update.mock.calls)
      expect(args.data).not.toHaveProperty('chargedPrice');
  });

  it('rejects a normal move when a saved team member can no longer perform their service', async () => {
    const { old, move, staff, db } = setup();
    staff.resolveStaffForService.mockImplementation(
      async (_location, _service, id) => (id === 'boris' ? [] : [{ id }]),
    );
    await expect(
      move({ startAt: '2026-11-10T12:00:00' }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_STAFF_NOT_FOUND' });
    expect(db.bookingItem.update).not.toHaveBeenCalled();
    expect(staff.resolveStaffForService).toHaveBeenCalledWith(
      old.locationId,
      'b',
      'boris',
    );
  });

  it.each([
    [{ staffId: 'anna' }, 'BOOKING_STAFF_ASSIGNMENT_INVALID'],
    [
      { staffAssignments: [{ bookingItemId: 'other', staffId: 'carol' }] },
      'BOOKING_STAFF_ASSIGNMENT_INVALID',
    ],
    [
      { staffAssignments: [{ bookingItemId: 'second', staffId: 'anna' }] },
      'BOOKING_STAFF_ASSIGNMENT_OVERLAP',
    ],
    [
      {
        staffAssignments: [
          { bookingItemId: 'second', staffId: 'carol' },
          { bookingItemId: 'second', staffId: 'carol' },
        ],
      },
      'BOOKING_STAFF_ASSIGNMENT_INVALID',
    ],
  ])('rejects invalid changes before writing %j', async (dto, errorCode) => {
    const { move, db } = setup();
    await expect(move(dto)).rejects.toMatchObject({ errorCode });
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('keeps the explicit manual interval without an availability check and still rejects overlapping staff', async () => {
    const { move, calendar, db } = setup();
    const interval = {
      startAt: '2026-11-10T12:00:00',
      endAt: '2026-11-10T13:00:00',
    };
    await move(interval);
    expect(calendar.findUnavailableSlot).not.toHaveBeenCalled();
    expect(
      db.bookingItem.update.mock.calls.map(([args]) =>
        args.data.endAt.toISOString(),
      ),
    ).toEqual(['2026-11-10T13:00:00.000Z', '2026-11-10T13:00:00.000Z']);
    await expect(
      move({
        ...interval,
        staffAssignments: [{ bookingItemId: 'second', staffId: 'anna' }],
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_STAFF_ASSIGNMENT_OVERLAP' });
  });

  it('gives an hourly line the length of its custom interval and drops its custom price', async () => {
    const { service, old } = setup();
    const composition = customTimeTimingsStub();
    vi.mocked(composition.lineServices).mockResolvedValue(
      new Map([
        ['a', { durationMode: 'RANGE' }],
        ['b', { durationMode: 'FIXED' }],
      ]) as never,
    );
    Object.assign(service, { composition });
    const priced = {
      ...old,
      items: old.items.map((item) => ({
        ...item,
        customPrice: new Prisma.Decimal('30.00'),
      })),
    };
    const { items } = await service.planMove(priced, {
      startAt: '2026-11-10T12:00:00',
      endAt: '2026-11-10T14:30:00',
    });
    const [hourly, fixed] = items;
    expect(hourly).toMatchObject({ serviceDuration: 150, customPrice: null });
    expect(fixed.serviceDuration).toBe(old.items[1].serviceDuration);
    expect(fixed.customPrice?.toFixed(2)).toBe('30.00');
    await expect(
      service.planMove(old, {
        startAt: '2026-11-10T12:00:00',
        endAt: '2026-11-10T14:32:00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_DURATION_INVALID' });
  });

  it('plans the items at their new staff and time before the transaction, writing nothing', async () => {
    const { old, service, db } = setup();
    const planned = await service.planMove(old, {
      startAt: '2026-11-10T12:00:00',
      staffAssignments: [{ bookingItemId: 'second', staffId: 'carol' }],
    });
    expect(planned.items).toEqual([
      expect.objectContaining({
        id: 'first',
        staffId: 'anna',
        startAt: new Date('2026-11-10T12:00:00.000Z'),
      }),
      expect.objectContaining({
        id: 'second',
        staffId: 'carol',
        startAt: new Date('2026-11-10T12:00:00.000Z'),
      }),
    ]);
    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.bookingItem.update).not.toHaveBeenCalled();
  });
});

describe('moveTargets', () => {
  /** Who performs each service: the answer the move itself gets for a chosen person. */
  function withPerformers(performers: Record<string, string[]>) {
    const context = setup();
    context.staff.resolveStaffForService.mockImplementation(
      async (_location, serviceId: string, id?: string) =>
        performers[serviceId]
          .filter((staffId) => !id || staffId === id)
          .map((staffId) => ({ id: staffId })),
    );
    return context;
  }
  const visit = (items: { id: string; serviceId: string }[]) => {
    const parts = items.map((item, index) =>
      booking({
        item: {
          ...item,
          sortOrder: index,
          startAt: new Date(Date.UTC(2026, 8, 24, 10 + index)),
          endAt: new Date(Date.UTC(2026, 8, 24, 11 + index)),
        },
      }),
    );
    return booking({
      items: parts.map((part) => part.items[0]),
      endAt: parts.at(-1)!.items[0].endAt,
    });
  };

  it('one visit: everyone who performs all its services, by name', async () => {
    const { service } = withPerformers({
      a: ['carol', 'anna', 'boris'],
      b: ['anna', 'carol'],
    });
    await expect(
      service.moveTargets(
        visit([
          { id: 'first', serviceId: 'a' },
          { id: 'second', serviceId: 'b' },
        ]),
      ),
    ).resolves.toEqual([
      { id: 'anna', name: 'имя anna' },
      { id: 'carol', name: 'имя carol' },
    ]);
  });

  it('is what the move accepts: the target passes, the rest is refused', async () => {
    const { service } = withPerformers({ a: ['anna', 'carol'] });
    const old = visit([{ id: 'first', serviceId: 'a' }]);
    const targets = (await service.moveTargets(old)).map((item) => item.id);
    const accepts = (staffId: string) =>
      service.planMove(old, { staffId }).then(
        () => true,
        () => false,
      );
    for (const staffId of ['anna', 'boris', 'carol'])
      await expect(accepts(staffId)).resolves.toBe(targets.includes(staffId));
  });
});
