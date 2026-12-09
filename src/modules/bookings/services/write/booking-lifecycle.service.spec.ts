import { Logger } from '@nestjs/common';
import { CancelledBy } from '@prisma/client';
import { booking } from '../../testing/factories/booking.factory.js';
import { AuditActorRole } from '../../../audit/enums/audit-actor-role.enum.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingLifecycleService } from './booking-lifecycle.service.js';
import { BookingStatusStepWriter } from './booking-status-step.writer.js';
import { CancellationInitiator } from '../../enums/cancellation-initiator.enum.js';
import { SYSTEM_ACTOR } from '../../../domain-events/constants/system-actor.js';
import { AuditEvent } from '../../../audit/enums/audit-event.enum.js';
import {
  BookingCancelled,
  BookingConfirmed,
  BookingDeleted,
  BookingRestored,
  BookingStatusChanged,
} from '../../events/booking.events.js';
import { BookingEventsService } from '../booking-events.service.js';
import { CRON_BATCH_SIZE } from '../../rules/booking-cron.rules.js';
import { SETTABLE_BOOKING_STATUSES } from '../../constants/settable-booking-statuses.js';

const actor = { name: 'Owner', role: AuditActorRole.OWNER };
function setup() {
  const old = booking();
  const cancelled = booking({ status: BookingStatus.CANCELLED });
  const tx = {
    booking: {
      update: vi.fn().mockResolvedValue(cancelled),
      updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      findUniqueOrThrow: vi.fn(async ({ where }: { where: { id: string } }) =>
        booking({ id: where.id, status: BookingStatus.COMPLETED }),
      ),
    },
    bookingStatusStep: { create: vi.fn() },
  };
  const db = {
    booking: { findMany: vi.fn().mockResolvedValue([old]) },
    $transaction: vi.fn(async (run: (value: typeof tx) => unknown) => run(tx)),
  };
  const locations = {
    getAutomaticProcessingCutoffs: vi
      .fn()
      .mockResolvedValue(new Map([['biz', null]])),
    acquireActiveOperationLock: vi.fn().mockResolvedValue(true),
    lockActive: vi.fn(),
    getLocale: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
  };
  const orders = {
    syncForBooking: vi.fn().mockResolvedValue([]),
    findBookingOrder: vi.fn().mockResolvedValue(null),
  };
  const payments = { paidAmount: vi.fn() };
  const write = {
    lockUnchangedBooking: vi.fn(),
  };
  const publisher = { publish: vi.fn() };
  const events = new BookingEventsService(
    publisher as never,
    locations as never,
  );
  const reschedule = { assertRestorable: vi.fn() };
  const service = new BookingLifecycleService(
    db as never,
    locations as never,
    orders as never,
    write as never,
    events,
    reschedule as never,
    payments as never,
    new BookingStatusStepWriter(),
  );
  return {
    old,
    tx,
    db,
    publisher,
    reschedule,
    service,
    orders,
    write,
    locations,
  };
}
describe('Booking lifecycle transaction boundaries', () => {
  it('records who decided a staff cancellation and leaves a step of the path', async () => {
    const { service, old, tx, publisher } = setup();
    await service.cancel(old, actor, CancelledBy.STAFF, {
      initiator: CancellationInitiator.CLIENT,
    });
    expect(tx.booking.update.mock.calls[0][0].data).toMatchObject({
      cancelledBy: CancelledBy.STAFF,
      cancellationInitiator: CancellationInitiator.CLIENT,
    });
    expect(tx.bookingStatusStep.create).toHaveBeenCalledExactlyOnceWith({
      data: {
        bookingId: old.id,
        status: BookingStatus.CANCELLED,
        actorName: 'Owner',
        actorRole: AuditActorRole.OWNER,
        automatic: false,
      },
    });
    expect(publisher.publish.mock.calls[0][2]).toMatchObject({
      data: { initiator: CancellationInitiator.CLIENT },
      audit: { payload: { initiator: CancellationInitiator.CLIENT } },
    });
  });

  it('a staff cancellation is the salon by default, a client link one is always the client', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const staff = setup();
      await staff.service.cancel(staff.old, actor, CancelledBy.STAFF, {});
      expect(staff.tx.booking.update.mock.calls[0][0].data).toMatchObject({
        cancellationInitiator: CancellationInitiator.SALON,
      });
      const client = setup();
      await client.service.cancelByClient(client.old, {});
      expect(client.tx.booking.update.mock.calls[0][0].data).toMatchObject({
        cancelledBy: CancelledBy.CLIENT,
        cancellationInitiator: CancellationInitiator.CLIENT,
      });
      expect(
        client.tx.bookingStatusStep.create.mock.calls[0][0].data,
      ).toMatchObject({
        status: BookingStatus.CANCELLED,
        actorRole: AuditActorRole.CLIENT,
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('a restored visit forgets who cancelled it', async () => {
    const { service, tx } = setup();
    const old = booking({ status: BookingStatus.CANCELLED });
    await service.updateStatus(old, actor, { status: BookingStatus.CONFIRMED });
    expect(tx.booking.update.mock.calls[0][0].data).toMatchObject({
      status: BookingStatus.CONFIRMED,
      cancelledBy: null,
      cancellationInitiator: null,
    });
    expect(tx.bookingStatusStep.create.mock.calls[0][0].data).toMatchObject({
      status: BookingStatus.CONFIRMED,
      automatic: false,
    });
  });

  it('a visit completed by the system leaves an automatic step without an author', async () => {
    const { service, tx } = setup();
    await service.completeInTransaction(booking(), SYSTEM_ACTOR, tx as never);
    expect(tx.bookingStatusStep.create.mock.calls[0][0].data).toMatchObject({
      status: BookingStatus.COMPLETED,
      actorName: null,
      actorRole: AuditActorRole.SYSTEM,
      automatic: true,
    });
  });

  it('lets a client cancel an upcoming visit and syncs its order as cancelled', async () => {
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
      expect(orders.syncForBooking).toHaveBeenCalledOnce();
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
      });
      await expect(service.cancelByClient(old, {})).rejects.toMatchObject({
        errorCode: 'BOOKING_CLIENT_ACTION_UNAVAILABLE',
      });
      expect(tx.booking.update).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
  it('frees the time by the status alone and publishes the cancellation in the same transaction', async () => {
    const { service, old, tx, publisher } = setup();
    await service.cancel(old, actor, CancelledBy.STAFF, {});
    expect(tx.booking.update.mock.calls[0][0].data.items).toBeUndefined();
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

  it('publishes a staff cancellation with the booking as it was', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    // 13:00 in Minsk.
    vi.setSystemTime(new Date('2026-09-23T10:00:00Z'));
    try {
      const { service, old, tx, publisher } = setup();
      old.startAt = new Date('2026-09-25T10:00:00Z');
      await service.cancel(old, actor, CancelledBy.STAFF, {});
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

  it('publishes no cancellation if the order sync fails', async () => {
    const { service, old, orders, publisher } = setup();
    orders.syncForBooking.mockRejectedValueOnce(new Error('write failed'));
    await expect(
      service.cancel(old, actor, CancelledBy.STAFF, {}),
    ).rejects.toThrow('write failed');
    expect(publisher.publish).not.toHaveBeenCalled();
  });
  it('checks availability before reopening a cancelled booking', async () => {
    const { service, tx, reschedule, publisher } = setup();
    const old = booking({ status: BookingStatus.CANCELLED });
    await service.updateStatus(old, actor, { status: BookingStatus.CONFIRMED });
    expect(reschedule.assertRestorable).toHaveBeenCalledWith(old, tx);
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

  it('does not complete a booking changed since the cron selected it', async () => {
    const { service, old, tx, orders } = setup();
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
    expect(orders.syncForBooking).not.toHaveBeenCalled();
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
  it('publishes booking.deleted in the deletion transaction; bookings write no acquisition', async () => {
    const { service, old, tx, publisher } = setup();
    await service.delete(old, actor);
    // The clients.acquisition subscriber hands the client to the earliest booking left.
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      tx,
      BookingDeleted,
      expect.objectContaining({
        data: expect.objectContaining({ bookingId: old.id }),
      }),
    );
    expect(tx.booking.update.mock.invocationCallOrder[0]).toBeLessThan(
      publisher.publish.mock.invocationCallOrder[0],
    );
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
    orders.syncForBooking.mockImplementation(
      async (_tx: unknown, completed: { id: string }) => {
        if (completed.id === 'b2') throw new Error('ORDER_CHANGED');
        return [];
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
    db.booking.findMany.mockResolvedValueOnce(page).mockResolvedValueOnce([]);

    await service.completeElapsed(now);

    expect(db.booking.findMany).toHaveBeenCalledTimes(2);
    const last = page[page.length - 1];
    expect(db.booking.findMany.mock.calls[1][0].where.OR).toEqual([
      { endAt: { gt: last.endAt } },
      { endAt: last.endAt, id: { gt: last.id } },
    ]);
  });
});
