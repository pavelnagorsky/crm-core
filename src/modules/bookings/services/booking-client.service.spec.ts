import { customTimeTimingsStub } from '../testing/custom-time-timings.stub.js';
import { bookingAbonementStub } from '../testing/booking-abonement.stub.js';
import { Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { pricingSnapshot } from '../../pricing/engine/testing/pricing-snapshot.factory.js';
import { createPricingFacadeStub } from '../../pricing/testing/pricing-facade.stub.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingClientService } from './booking-client.service.js';
import { BookingRepricingService } from './write/booking-repricing.service.js';
import { BookingRescheduleService } from './write/booking-reschedule.service.js';

function setup() {
  const old = booking({
    startAt: new Date('2026-10-28T10:00:00Z'),
    endAt: new Date('2026-10-28T11:00:00Z'),
    item: {
      customPrice: new Prisma.Decimal('42'),
      staffId: 'anna',
    },
  });
  const location = {
    timezone: 'Europe/Minsk',
    clientChangesEnabled: true,
    clientChangeNoticeMinutes: 0,
    isBookingConfirmationRequired: false,
    slotIntervalMinutes: 15,
    advanceBookingWindowDays: 60,
    minimumBookingNoticeMinutes: 60,
  };
  const locations = {
    findById: vi.fn().mockResolvedValue(location),
    lockActive: vi.fn(),
  };
  const calendar = {
    getRescheduleSlots: vi
      .fn()
      .mockResolvedValue([{ date: '2026-10-29', slots: [{ time: '14:00' }] }]),
  };
  const staffDays = { lock: vi.fn() };
  const slots = { assertSlotsAvailable: vi.fn() };
  const write = { lockUnchangedBooking: vi.fn() };
  const tx = {
    booking: {
      update: vi.fn().mockResolvedValue({
        ...old,
        startAt: new Date('2026-10-29T11:00:00Z'),
      }),
    },
    bookingItem: { update: vi.fn() },
  };
  const db = {
    $transaction: vi.fn(async (run: (value: typeof tx) => unknown) => run(tx)),
  };
  const events = { edited: vi.fn() };
  const statusSteps = { write: vi.fn() };
  const staff = {
    resolveStaffForService: vi.fn().mockResolvedValue([{ id: 'anna' }]),
  };
  // The booking is priced again at the new time: haircut costs 50, its custom price 42 stays.
  const repricing = new BookingRepricingService(
    createPricingFacadeStub(
      pricingSnapshot({ services: { haircut: 5000 }, bundles: [] }),
    ),
    {
      getBookingSettings: vi
        .fn()
        .mockResolvedValue({ brandId: 'brand', timezone: 'Europe/Minsk' }),
    } as never,
    { quoteVisitDrafts: vi.fn(async () => null) } as never,
    bookingAbonementStub(),
  );
  const reschedule = new BookingRescheduleService(
    testDb(db),
    staff as never,
    locations as never,
    { repriceBookingDrafts: vi.fn() } as never,
    write as never,
    staffDays as never,
    slots as never,
    repricing,
    events as never,
    statusSteps as never,
    customTimeTimingsStub(),
    {} as never,
  );
  const service = new BookingClientService(
    reschedule,
    {} as never,
    calendar as never,
    {} as never,
    { getBookingSettings: vi.fn(async () => location) } as never,
    {} as never,
    {} as never,
  );
  return {
    service,
    old,
    calendar,
    staffDays,
    slots,
    write,
    tx,
    events,
    staff,
    location,
    statusSteps,
  };
}

describe('Client booking changes', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-26T09:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('moves in the location timezone without changing staff, prices or duration, and publishes the change in its transaction', async () => {
    const { service, old, tx, slots, write, events, calendar, staff } = setup();
    await service.rescheduleByClient(old, {
      startAt: '2026-10-29T14:00:00',
      expectedTotal: '42.00',
    });
    expect(calendar.getRescheduleSlots).not.toHaveBeenCalled();
    expect(staff.resolveStaffForService).toHaveBeenCalledWith(
      'biz',
      'haircut',
      'anna',
    );
    expect(write.lockUnchangedBooking).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'booking-1' }),
    );
    expect(slots.assertSlotsAvailable).toHaveBeenCalledWith(
      'biz',
      expect.any(Array),
      'Europe/Minsk',
    );
    expect(tx.bookingItem.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          staffId: 'anna',
          staffName: 'Anna',
          stage: 0,
          startAt: new Date('2026-10-29T11:00:00Z'),
          endAt: new Date('2026-10-29T12:00:00Z'),
          serviceDuration: 60,
          people: 1,
        },
      }),
    );
    expect(tx.booking.update.mock.calls[0][0].data).toEqual({
      startAt: new Date('2026-10-29T11:00:00Z'),
      endAt: new Date('2026-10-29T12:00:00Z'),
      items: {
        update: [
          {
            where: { id: 'booking-1-item-1' },
            data: expect.objectContaining({
              chargedPrice: new Prisma.Decimal('50.00'),
              customPrice: new Prisma.Decimal('42'),
              priceAdjustments: { deleteMany: {}, create: [] },
            }),
          },
        ],
      },
      promoCode: null,
    });
    expect(events.edited).toHaveBeenCalledExactlyOnceWith(
      old,
      expect.objectContaining({ startAt: new Date('2026-10-29T11:00:00Z') }),
      expect.objectContaining({ role: AuditActorRole.CLIENT }),
      null,
      undefined,
      undefined,
    );
  });

  it('a move in the bot of the salon says so in its event', async () => {
    const { service, old, events } = setup();
    await service.rescheduleByClient(
      old,
      { startAt: '2026-10-29T14:00:00', expectedTotal: '42.00' },
      { viaBot: true },
    );
    expect(events.edited.mock.calls[0].at(-1)).toBe(true);
  });

  it('takes a confirmed visit back to a request when the location confirms online bookings by hand', async () => {
    const { service, old, tx, location, statusSteps } = setup();
    location.isBookingConfirmationRequired = true;
    await service.rescheduleByClient(old, {
      startAt: '2026-10-29T14:00:00',
      expectedTotal: '42.00',
    });
    expect(tx.booking.update.mock.calls[0][0].data).toMatchObject({
      status: BookingStatus.PENDING,
    });
    expect(statusSteps.write).toHaveBeenCalledExactlyOnceWith(
      old.id,
      BookingStatus.PENDING,
      expect.objectContaining({ role: AuditActorRole.CLIENT }),
    );
  });

  it('keeps the status of a visit the location does not confirm by hand', async () => {
    const { service, old, tx, statusSteps } = setup();
    await service.rescheduleByClient(old, {
      startAt: '2026-10-29T14:00:00',
      expectedTotal: '42.00',
    });
    expect(tx.booking.update.mock.calls[0][0].data).not.toHaveProperty(
      'status',
    );
    expect(statusSteps.write).not.toHaveBeenCalled();
  });

  it.each([
    ['past the location deadline', { clientChangeNoticeMinutes: 2880 }],
    ['with guest changes off', { clientChangesEnabled: false }],
  ])(
    'refuses moves and their times %s with BOOKING_CLIENT_CHANGE_DEADLINE_PASSED, before any write',
    async (_case, policy) => {
      const { service, old, tx, calendar, location } = setup();
      Object.assign(location, policy);
      // 2026-10-26T10:00Z is 48 hours before the visit.
      vi.setSystemTime(new Date('2026-10-26T10:00:00Z'));
      await expect(
        service.rescheduleByClient(old, {
          startAt: '2026-10-29T14:00:00',
          expectedTotal: '42.00',
        }),
      ).rejects.toMatchObject({
        errorCode: 'BOOKING_CLIENT_CHANGE_DEADLINE_PASSED',
      });
      await expect(
        service.availableSlots(old, { from: '2026-10-29', to: '2026-10-30' }),
      ).rejects.toMatchObject({
        errorCode: 'BOOKING_CLIENT_CHANGE_DEADLINE_PASSED',
      });
      expect(tx.booking.update).not.toHaveBeenCalled();
      expect(calendar.getRescheduleSlots).not.toHaveBeenCalled();
    },
  );

  it('rejects a price other than the one of the slot with PRICE_CHANGED, before any write', async () => {
    const { service, old, tx } = setup();
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '40.00',
      }),
    ).rejects.toMatchObject({
      errorCode: 'PRICE_CHANGED',
      payload: {
        expectedTotal: '40.00',
        total: '42.00',
        items: [
          expect.objectContaining({ serviceId: 'haircut', price: '42.00' }),
        ],
      },
    });
    expect(tx.bookingItem.update).not.toHaveBeenCalled();
    expect(tx.booking.update).not.toHaveBeenCalled();
  });

  it('rejects a slot that became occupied after the preview, before changing calendar or booking', async () => {
    const { service, old, tx, slots, events } = setup();
    slots.assertSlotsAvailable.mockRejectedValue(new Error('slot occupied'));
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toThrow('slot occupied');
    expect(tx.bookingItem.update).not.toHaveBeenCalled();
    expect(tx.booking.update).not.toHaveBeenCalled();
    expect(events.edited).not.toHaveBeenCalled();
  });

  it('rejects stale booking data before writing', async () => {
    const { service, old, write, tx } = setup();
    write.lockUnchangedBooking.mockRejectedValue(
      new Error('concurrent update'),
    );
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toThrow('concurrent update');
    expect(tx.bookingItem.update).not.toHaveBeenCalled();
  });

  it.each([
    BookingStatus.CANCELLED,
    BookingStatus.COMPLETED,
    BookingStatus.NO_SHOW,
  ])('rejects changes to %s', async (status) => {
    const { service, old, calendar } = setup();
    old.status = status;
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_CLIENT_ACTION_UNAVAILABLE' });
    expect(calendar.getRescheduleSlots).not.toHaveBeenCalled();
  });

  it('rejects a booking that starts while waiting for the slot locks', async () => {
    const { service, old, staffDays, tx } = setup();
    staffDays.lock.mockImplementation(() => {
      vi.setSystemTime(new Date('2026-10-28T10:00:00Z'));
    });
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_CLIENT_ACTION_UNAVAILABLE' });
    expect(tx.bookingItem.update).not.toHaveBeenCalled();
  });

  it('rejects a destination outside the time grid', async () => {
    const { service, old, tx } = setup();
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:01:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
    expect(tx.booking.update).not.toHaveBeenCalled();
  });

  it('rejects staff who can no longer perform the booked service inside the transaction', async () => {
    const { service, old, staff, tx } = setup();
    staff.resolveStaffForService.mockResolvedValue([]);
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_STAFF_NOT_FOUND' });
    expect(tx.booking.update).not.toHaveBeenCalled();
  });

  it('rechecks whether the visit has started after the availability queries', async () => {
    const { service, old, slots, tx } = setup();
    slots.assertSlotsAvailable.mockImplementation(() => {
      vi.setSystemTime(old.startAt);
    });
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_CLIENT_ACTION_UNAVAILABLE' });
    expect(tx.bookingItem.update).not.toHaveBeenCalled();
  });

  it('fails the move when its event cannot be written: both share the transaction', async () => {
    const { service, old, events } = setup();
    events.edited.mockRejectedValue(new Error('outbox down'));
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-29T14:00:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toThrow('outbox down');
  });

  it('publishes nothing for an unchanged time', async () => {
    const { service, old, tx, events } = setup();
    await expect(
      service.rescheduleByClient(old, {
        startAt: '2026-10-28T13:00:00',
        expectedTotal: '42.00',
      }),
    ).resolves.toBe(old);
    expect(tx.booking.update).not.toHaveBeenCalled();
    expect(events.edited).not.toHaveBeenCalled();
  });

  it('rejects nonexistent local times instead of moving the visit to another hour', async () => {
    const { service, location, tx } = setup();
    vi.setSystemTime(new Date('2027-03-27T09:00:00Z'));
    location.timezone = 'Europe/Berlin';
    const scheduled = booking({
      startAt: new Date('2027-03-30T10:00:00Z'),
      endAt: new Date('2027-03-30T11:00:00Z'),
    });
    await expect(
      service.rescheduleByClient(scheduled, {
        startAt: '2027-03-28T02:30:00',
        expectedTotal: '42.00',
      }),
    ).rejects.toMatchObject({ errorCode: 'BOOKING_SLOT_UNAVAILABLE' });
    expect(tx.booking.update).not.toHaveBeenCalled();
  });
});

describe('Client booking reviews', () => {
  const completed = booking({ status: BookingStatus.COMPLETED });
  const review = { id: 'review', rating: 5 };

  function reviewSetup(settings: Record<string, unknown> = {}) {
    const locations = {
      getBookingSettings: vi.fn().mockResolvedValue({
        reviewsEnabled: true,
        googleReviewUrl: 'https://g.page/r/abc',
        yandexReviewUrl: null,
        ...settings,
      }),
    };
    const reviews = {
      getBookingReviewState: vi
        .fn()
        .mockResolvedValue({ canReview: true, review: null }),
      submitForBooking: vi.fn().mockResolvedValue({ review, created: true }),
    };
    const service = new BookingClientService(
      {} as never,
      {} as never,
      {} as never,
      reviews as never,
      locations as never,
      {} as never,
      {} as never,
    );
    return { service, reviews, locations };
  }

  it('passes the location reviews switch to the reviews domain on submit', async () => {
    const { service, reviews } = reviewSetup({ reviewsEnabled: false });
    await service.submitReview(completed, { rating: 5, text: 'ok' });
    expect(reviews.submitForBooking).toHaveBeenCalledWith(
      completed,
      { rating: 5, text: 'ok' },
      false,
    );
  });

  it('returns the saved review, new or updated', async () => {
    const { service, reviews } = reviewSetup();
    expect(
      await service.submitReview(completed, { rating: 5, text: 'ok' }),
    ).toBe(review);
    reviews.submitForBooking.mockResolvedValue({ review, created: false });
    expect(
      await service.submitReview(completed, { rating: 4, text: 'ok' }),
    ).toBe(review);
  });
});
