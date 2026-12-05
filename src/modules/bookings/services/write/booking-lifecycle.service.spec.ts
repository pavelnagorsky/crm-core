import { Logger } from '@nestjs/common';
import { CancelledBy, ClientNoticeType } from '@prisma/client';
import { booking } from '../../testing/factories/booking.factory.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { NO_CLIENT_NOTICE } from '../../rules/booking-client-notice.rules.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import {
  BookingCancelled,
  BookingConfirmed,
  BookingRestored,
  BookingStatusChanged,
} from '../../events/booking.events.js';
import { BookingEventsService } from '../booking-events.service.js';
import { CRON_BATCH_SIZE } from '../../rules/booking-cron.rules.js';
import { SETTABLE_BOOKING_STATUSES } from '../../constants/settable-booking-statuses.js';
import { clientNotificationsStub } from '../../testing/client-notifications.stub.js';

const actor = { name: 'Owner', role: AuditActorRole.OWNER };
function setup() {
  const old = booking({ item: { calendarEventId: 'event' } });
  const cancelled = booking({ status: BookingStatus.CANCELLED });
  const tx = {
    booking: {
      update: vi.fn().mockResolvedValue(cancelled),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) =>
        booking({ id: where.id, status: BookingStatus.COMPLETED }),
      ),
    },
  };
  const db = {
    booking: { findMany: vi.fn().mockResolvedValue([old]) },
    $transaction: vi.fn(async (run: (value: typeof tx) => unknown) => run(tx)),
  };
  const calendar = { deleteBookingEvents: vi.fn() };
  const locations = {
    getAutomaticProcessingCutoffs: vi
      .fn()
      .mockResolvedValue(new Map([['biz', null]])),
    acquireActiveOperationLock: vi.fn().mockResolvedValue(true),
    getLocale: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
  };
  const clientNotifications = clientNotificationsStub();
  const earnings = {
    recordForCompletedBooking: vi.fn(),
    syncForCompletedBooking: vi.fn(),
  };
  const orders = {
    removeDraftProductsForBooking: vi.fn().mockResolvedValue([]),
    syncCompletedBooking: vi.fn(),
    findBookingOrder: vi.fn().mockResolvedValue(null),
  };
  const payments = { paidAmount: vi.fn() };
  const write = {
    lockUnchangedBooking: vi.fn().mockResolvedValue(NO_CLIENT_NOTICE),
    lockActiveLocation: vi.fn(),
  };
  const publisher = { publish: vi.fn() };
  const events = new BookingEventsService(
    publisher as never,
    locations as never,
  );
  const reschedule = { restoreBookingEvents: vi.fn() };
  const clientLink = { releaseAcquisition: vi.fn() };
  const service = new BookingLifecycleService(
    db as never,
    calendar as never,
    locations as never,
    earnings as never,
    orders as never,
    write as never,
    events,
    reschedule as never,
    { cancelPendingForBooking: vi.fn() } as never,
    payments as never,
    clientNotifications as never,
    clientLink as never,
  );
  return {
    old,
    tx,
    db,
    calendar,
    publisher,
    reschedule,
    service,
    orders,
    earnings,
    write,
    clientNotifications,
    clientLink,
    locations,
  };
}
describe('Booking lifecycle transaction boundaries', () => {
  it('lets a client cancel an upcoming visit without touching completed-order operations', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const { service, old, tx, orders } = setup();
      await service.cancelByClient(old, { reason: 'Changed plans' });
      expect(tx.booking.update).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            cancelledBy: CancelledBy.CLIENT,
            cancellationReason: 'Changed plans',
          }),
        }),
      );
      expect(orders.syncCompletedBooking).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([BookingStatus.COMPLETED, BookingStatus.NO_SHOW])(
    'prevents client cancellation of %s',
    async (status) => {
      const { service, old, tx } = setup();
      old.status = status;
      await expect(service.cancelByClient(old, {})).rejects.toMatchObject({
        errorCode: 'BOOKING_CLIENT_ACTION_UNAVAILABLE',
      });
      expect(tx.booking.update).not.toHaveBeenCalled();
    },
  );

  it('rechecks the start time after waiting for the booking lock', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const { service, old, write, tx } = setup();
      write.lockUnchangedBooking.mockImplementation(async () => {
        vi.setSystemTime(old.startAt);
        return NO_CLIENT_NOTICE;
      });
      await expect(service.cancelByClient(old, {})).rejects.toMatchObject({
        errorCode: 'BOOKING_CLIENT_ACTION_UNAVAILABLE',
      });
      expect(tx.booking.update).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it('releases cancelled calendar events and publishes the cancellation in the same transaction', async () => {
    const { service, old, tx, calendar, publisher } = setup();
    await service.cancel(old, actor, CancelledBy.STAFF, {});
    expect(calendar.deleteBookingEvents).toHaveBeenCalledWith(['event'], tx);
    expect(tx.booking.update.mock.calls[0][0].data.items).toEqual({
      updateMany: { where: {}, data: { calendarEventId: null } },
    });
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      tx,
      BookingCancelled,
      expect.objectContaining({
        actor,
        audit: expect.objectContaining({
          eventType: AuditEvent.BOOKING_CANCELLED,
        }),
      }),
    );
  });
  it('publishes a cancellation by the client as the client', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const { service, old, tx, publisher } = setup();
      await service.cancelByClient(old, {});
      expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
        tx,
        BookingCancelled,
        expect.objectContaining({
          actor: expect.objectContaining({ role: AuditActorRole.CLIENT }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('queues the client notice of a staff cancellation after the undo window', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 13:00 in Minsk.
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const { service, old, tx, publisher, clientNotifications } = setup();
      old.startAt = new Date('2026-09-25T10:00:00Z');
      await service.cancel(old, actor, CancelledBy.STAFF, {});
      expect(clientNotifications.emailSettings).toHaveBeenCalledWith(
        old.locationId,
      );
      expect(tx.booking.update.mock.calls[0][0].data).toMatchObject({
        clientNoticeAt: new Date('2026-09-23T10:02:00Z'),
        clientNoticeType: ClientNoticeType.CANCELLED,
      });
      // Subscribers read the booking as it was before the cancellation.
      expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
        tx,
        BookingCancelled,
        expect.objectContaining({
          actor,
          data: expect.objectContaining({
            bookingId: old.id,
            before: expect.objectContaining({ status: old.status }),
          }),
        }),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('holds a cancellation of the night until 9:00 of the location', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 23:00 in Minsk.
    vi.setSystemTime(new Date('2026-09-23T20:00:00Z'));
    try {
      const { service, old, tx } = setup();
      old.startAt = new Date('2026-09-25T10:00:00Z');
      await service.cancel(old, actor, CancelledBy.STAFF, {});
      expect(tx.booking.update.mock.calls[0][0].data.clientNoticeAt).toEqual(
        new Date('2026-09-24T06:00:00Z'),
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('stays silent about a cancellation while the creation notice is still queued', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const { service, old, tx, write } = setup();
      old.startAt = new Date('2026-09-25T10:00:00Z');
      write.lockUnchangedBooking.mockResolvedValue({
        clientNoticeAt: new Date(),
        clientNoticeType: ClientNoticeType.CREATED,
        clientNoticeFromStartAt: null,
        clientNoticeFromTotal: null,
      });
      await service.cancel(old, actor, CancelledBy.STAFF, {});
      expect(tx.booking.update.mock.calls[0][0].data).toMatchObject(
        NO_CLIENT_NOTICE,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('queues nothing when the client cancels', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const { service, old, tx, clientNotifications } = setup();
      await service.cancelByClient(old, {});
      expect(tx.booking.update.mock.calls[0][0].data).toMatchObject(
        NO_CLIENT_NOTICE,
      );
      expect(clientNotifications.emailSettings).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('cancels and deletes every event of a parallel team under the same booking transaction', async () => {
    const { service, old, tx, calendar } = setup();
    old.executionMode = 'PARALLEL';
    old.items.push({
      ...old.items[0],
      id: 'second-item',
      staffId: 'boris',
      calendarEventId: 'event-2',
    });
    await service.cancel(old, actor, CancelledBy.STAFF, {});
    expect(calendar.deleteBookingEvents).toHaveBeenLastCalledWith(
      ['event', 'event-2'],
      tx,
    );
    await service.delete(old, actor);
    expect(calendar.deleteBookingEvents).toHaveBeenLastCalledWith(
      ['event', 'event-2'],
      tx,
    );
  });
  it('publishes no cancellation if the calendar write fails', async () => {
    const { service, old, calendar, publisher } = setup();
    calendar.deleteBookingEvents.mockRejectedValue(new Error('write failed'));
    await expect(
      service.cancel(old, actor, CancelledBy.STAFF, {}),
    ).rejects.toThrow('write failed');
    expect(publisher.publish).not.toHaveBeenCalled();
  });
  it('checks availability and restores events before reopening a cancelled booking', async () => {
    const { service, tx, reschedule, publisher } = setup();
    const old = booking({ status: BookingStatus.CANCELLED });
    await service.updateStatus(old, actor, { status: BookingStatus.CONFIRMED });
    expect(reschedule.restoreBookingEvents).toHaveBeenCalledWith(old, tx);
    // Only the restore: never also a status change.
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      tx,
      BookingRestored,
      expect.objectContaining({
        audit: expect.objectContaining({
          payload: {
            from: BookingStatus.CANCELLED,
            to: BookingStatus.CONFIRMED,
          },
        }),
      }),
    );
    expect(tx.booking.update.mock.calls[0][0].data).toMatchObject({
      cancelledAt: null,
      cancelledBy: null,
      cancellationReason: null,
    });
  });
  it('publishes only BookingConfirmed in the transaction that confirms a request', async () => {
    const { service, tx, publisher } = setup();
    const confirmed = booking({ status: BookingStatus.CONFIRMED });
    tx.booking.update.mockResolvedValue(confirmed);
    const request = booking({ status: BookingStatus.PENDING });
    await service.updateStatus(request, actor, {
      status: BookingStatus.CONFIRMED,
    });
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      tx,
      BookingConfirmed,
      expect.objectContaining({
        actor,
        data: expect.objectContaining({ bookingId: request.id }),
      }),
    );
  });

  describe('confirmByClient', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('confirms a pending visit as the client', async () => {
      const { service, tx, publisher } = setup();
      tx.booking.update.mockResolvedValue(
        booking({ status: BookingStatus.CONFIRMED }),
      );
      const request = booking({ status: BookingStatus.PENDING });
      await service.confirmByClient(request);
      expect(tx.booking.update.mock.calls[0][0].data).toMatchObject({
        status: BookingStatus.CONFIRMED,
      });
      expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
        tx,
        BookingConfirmed,
        expect.objectContaining({
          actor: expect.objectContaining({ role: AuditActorRole.CLIENT }),
          audit: expect.objectContaining({
            payload: {
              from: BookingStatus.PENDING,
              to: BookingStatus.CONFIRMED,
            },
          }),
        }),
      );
    });

    it.each([
      BookingStatus.CONFIRMED,
      BookingStatus.CANCELLED,
      BookingStatus.COMPLETED,
    ])('refuses a %s booking with 409', async (status) => {
      const { service, tx } = setup();
      await expect(
        service.confirmByClient(booking({ status })),
      ).rejects.toMatchObject({
        errorCode: 'BOOKING_CANNOT_CONFIRM',
        status: 409,
      });
      expect(tx.booking.update).not.toHaveBeenCalled();
    });

    it('refuses once the visit has started while waiting for the lock', async () => {
      const { service, tx, write } = setup();
      const request = booking({ status: BookingStatus.PENDING });
      write.lockUnchangedBooking.mockImplementation(async () => {
        vi.setSystemTime(request.startAt);
        return NO_CLIENT_NOTICE;
      });
      await expect(service.confirmByClient(request)).rejects.toMatchObject({
        errorCode: 'BOOKING_CANNOT_CONFIRM',
      });
      expect(tx.booking.update).not.toHaveBeenCalled();
    });
  });

  it('publishes other status changes as BookingStatusChanged', async () => {
    const { service, old, tx, publisher } = setup();
    await service.updateStatus(old, actor, { status: BookingStatus.NO_SHOW });
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      tx,
      BookingStatusChanged,
      expect.objectContaining({
        data: {
          bookingId: old.id,
          from: BookingStatus.CONFIRMED,
          to: BookingStatus.NO_SHOW,
        },
      }),
    );
  });

  it('drops a pending cancellation when the booking is restored, and brings back a pending move', async () => {
    const { service, tx, write } = setup();
    const old = booking({ status: BookingStatus.CANCELLED });
    write.lockUnchangedBooking.mockResolvedValue({
      clientNoticeAt: new Date('2026-09-23T10:02:00Z'),
      clientNoticeType: ClientNoticeType.CANCELLED,
      clientNoticeFromStartAt: null,
      clientNoticeFromTotal: null,
    });
    await service.updateStatus(old, actor, { status: BookingStatus.CONFIRMED });
    expect(tx.booking.update.mock.calls[0][0].data).toMatchObject(
      NO_CLIENT_NOTICE,
    );

    const from = new Date(old.startAt.getTime() - 3_600_000);
    write.lockUnchangedBooking.mockResolvedValue({
      clientNoticeAt: new Date('2026-09-23T10:02:00Z'),
      clientNoticeType: ClientNoticeType.CANCELLED,
      clientNoticeFromStartAt: from,
      clientNoticeFromTotal: null,
    });
    await service.updateStatus(old, actor, { status: BookingStatus.CONFIRMED });
    expect(tx.booking.update.mock.calls[1][0].data).toMatchObject({
      clientNoticeType: ClientNoticeType.RESCHEDULED,
      clientNoticeFromStartAt: from,
    });
  });

  it('does not complete a booking changed since the cron selected it', async () => {
    const { service, old, tx, orders, earnings } = setup();
    const now = new Date('2026-10-17');
    await expect(service.completeElapsed(now)).resolves.toBe(0);
    expect(tx.booking.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          updatedAt: old.updatedAt,
          endAt: { lte: now },
        }),
      }),
    );
    expect(orders.syncCompletedBooking).not.toHaveBeenCalled();
    expect(earnings.recordForCompletedBooking).not.toHaveBeenCalled();
  });
});

describe('Booking status rules (PATCH status)', () => {
  it.each([BookingStatus.COMPLETED, BookingStatus.NO_SHOW] as const)(
    'refuses %s before the visit starts, as creation does',
    async (status) => {
      const { service, tx, publisher } = setup();
      const upcoming = booking({
        startAt: new Date(Date.now() + 3_600_000),
        endAt: new Date(Date.now() + 7_200_000),
      });
      await expect(
        service.updateStatus(upcoming, actor, { status }),
      ).rejects.toMatchObject({
        errorCode: 'BOOKING_STATUS_BEFORE_START',
        status: 400,
      });
      expect(tx.booking.update).not.toHaveBeenCalled();
      expect(publisher.publish).not.toHaveBeenCalled();
    },
  );

  it('lets an upcoming visit be confirmed or cancelled back', async () => {
    const { service, tx } = setup();
    const upcoming = booking({
      status: BookingStatus.PENDING,
      startAt: new Date(Date.now() + 3_600_000),
    });
    await service.updateStatus(upcoming, actor, {
      status: BookingStatus.CONFIRMED,
    });
    expect(tx.booking.update).toHaveBeenCalledOnce();
  });

  it.each(SETTABLE_BOOKING_STATUSES)(
    'the same status %s again writes and publishes nothing',
    async (status) => {
      const { service, db, publisher } = setup();
      const current = booking({ status });
      await expect(
        service.updateStatus(current, actor, { status }),
      ).resolves.toBe(current);
      expect(db.$transaction).not.toHaveBeenCalled();
      expect(publisher.publish).not.toHaveBeenCalled();
    },
  );
});

describe('Booking deletion and the client acquisition', () => {
  it('hands the acquisition of the client to the earliest booking left, in the deletion transaction', async () => {
    const { service, old, tx, clientLink } = setup();
    await service.delete(old, actor);
    expect(clientLink.releaseAcquisition).toHaveBeenCalledExactlyOnceWith(
      old.clientId,
      old.id,
      tx,
    );
    // After the booking is marked deleted, so it is not its own successor.
    expect(tx.booking.update.mock.invocationCallOrder[0]).toBeLessThan(
      clientLink.releaseAcquisition.mock.invocationCallOrder[0],
    );
  });

  it('an anonymous booking touches no client', async () => {
    const { service, clientLink } = setup();
    await service.delete(booking({ clientId: null }), actor);
    expect(clientLink.releaseAcquisition).not.toHaveBeenCalled();
  });
});

describe('Auto-completion of elapsed visits (cron)', () => {
  const now = new Date('2026-10-17T00:00:00Z');
  const due = (id: string, endAt: Date) =>
    booking({ id, endAt, startAt: new Date(endAt.getTime() - 3_600_000) });

  it('reads pages of 200 by end time, without the full items', async () => {
    const { service, db } = setup();
    await service.completeElapsed(now);
    const args = db.booking.findMany.mock.calls[0][0];
    expect(args).toMatchObject({
      take: CRON_BATCH_SIZE,
      orderBy: [{ endAt: 'asc' }, { id: 'asc' }],
    });
    expect(args.include).toBeUndefined();
    expect(args.select).toMatchObject({ id: true, updatedAt: true });
  });

  it('a visit that fails is logged and the others are still completed', async () => {
    const { service, db, tx, publisher, orders } = setup();
    const first = due('b1', new Date('2026-10-01T10:00:00Z'));
    const second = due('b2', new Date('2026-10-01T11:00:00Z'));
    const third = due('b3', new Date('2026-10-01T12:00:00Z'));
    db.booking.findMany.mockResolvedValue([first, second, third]);
    tx.booking.updateMany.mockResolvedValue({ count: 1 });
    orders.syncCompletedBooking.mockImplementation(
      async (completed: { id: string }) => {
        if (completed.id === 'b2') throw new Error('STAFF_EARNING_DATE_LOCKED');
      },
    );
    const logged = vi
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    await expect(service.completeElapsed(now)).resolves.toBe(2);

    expect(db.$transaction).toHaveBeenCalledTimes(3);
    expect(publisher.publish).toHaveBeenCalledTimes(2);
    expect(logged).toHaveBeenCalledOnce();
    expect(logged.mock.calls[0][0]).toContain('bookingId=b2');
    logged.mockRestore();
  });

  it('reads the next page after a full one, from the last visit read', async () => {
    const { service, db } = setup();
    const page = Array.from({ length: CRON_BATCH_SIZE }, (_, index) =>
      due(`b${index}`, new Date('2026-10-01T10:00:00Z')),
    );
    db.booking.findMany
      .mockResolvedValueOnce(page)
      .mockResolvedValueOnce([]);

    await service.completeElapsed(now);

    expect(db.booking.findMany).toHaveBeenCalledTimes(2);
    const last = page[page.length - 1];
    expect(db.booking.findMany.mock.calls[1][0].where.OR).toEqual([
      { endAt: { gt: last.endAt } },
      { endAt: last.endAt, id: { gt: last.id } },
    ]);
  });
});
