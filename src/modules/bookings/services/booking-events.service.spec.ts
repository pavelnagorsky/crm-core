import { CancelledBy, Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { AuditEntity } from '../../audit/enums/audit-entity.enum.js';
import { AuditEvent } from '../../audit/enums/audit-event.enum.js';
import { BookingChange } from '../enums/booking-change.enum.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import {
  BookingCancelled,
  BookingCompleted,
  BookingConfirmed,
  BookingCreated,
  BookingPaid,
  BookingReviewRequestDue,
  BookingRescheduled,
  BookingRestored,
  BookingStatusChanged,
  BookingUpdated,
} from '../events/booking.events.js';
import { booking } from '../testing/factories/booking.factory.js';
import { BookingEventsService } from './booking-events.service.js';

const actor = { id: 'u1', name: 'Olga', role: AuditActorRole.OWNER };
const tx = {
  $queryRaw: vi.fn().mockResolvedValue([{ version: 7 }]),
  booking: {
    findUniqueOrThrow: vi.fn().mockImplementation(async () => booking()),
  },
} as never;

function setup() {
  const publisher = { publish: vi.fn() };
  const locations = {
    getLocale: vi.fn().mockResolvedValue({ timezone: 'UTC', currency: 'BYN' }),
  };
  const service = new BookingEventsService(
    publisher as never,
    locations as never,
    testDb(),
  );
  const published = () =>
    publisher.publish.mock.calls.map(([type, input]) => ({
      type,
      input,
    }));
  return { service, publisher, published };
}

describe('Booking events', () => {
  it('raises the version and carries it, with the booking after the change, in a state event', async () => {
    const { service, published } = setup();
    await inTransaction(tx, () =>
      service.cancelled(booking(), actor, CancelledBy.STAFF, null, []),
    );
    const [event] = published();
    expect(event.input.subject).toMatchObject({
      type: AuditEntity.BOOKING,
      version: 7,
    });
    expect(event.input.data.after).toMatchObject({
      status: BookingStatus.CONFIRMED,
      staffIds: ['anna'],
      serviceIds: ['haircut'],
      servicesTotal: '50.00',
    });
  });

  it('raises the version of a payment, which carries no after', async () => {
    const { service, published } = setup();
    await inTransaction(tx, () => service.paid(booking(), actor));
    const [event] = published();
    expect(event.type).toBe(BookingPaid);
    expect(event.input.subject.version).toBe(7);
    expect(event.input.data).toEqual({ bookingId: booking().id });
  });

  it('a review request leaves the booking and its version alone, and carries no after', async () => {
    const { service, published } = setup();
    await inTransaction(tx, () => service.reviewRequestDue(booking()));
    const [event] = published();
    expect(event.type).toBe(BookingReviewRequestDue);
    expect(event.input.subject.version).toBeUndefined();
    expect(event.input.data).not.toHaveProperty('after');
  });

  it('fails when the booking is gone, publishing nothing', async () => {
    const { service, published } = setup();
    const gone = { $queryRaw: vi.fn().mockResolvedValue([]) } as never;
    await expect(
      inTransaction(gone, () => service.paid(booking(), actor)),
    ).rejects.toThrow('not found');
    expect(published()).toHaveLength(0);
  });

  it('publishes the creation with its journal entry', async () => {
    const { service, published } = setup();
    const created = booking({ status: BookingStatus.PENDING });
    await inTransaction(tx, () => service.created(created, actor, 'BYN', null));
    const [event] = published();
    expect(event.type).toBe(BookingCreated);
    expect(event.input).toMatchObject({
      locationId: created.locationId,
      actor,
      subject: { type: AuditEntity.BOOKING, id: created.id },
      data: { bookingId: created.id, status: BookingStatus.PENDING },
      audit: {
        eventType: AuditEvent.BOOKING_CREATED,
        payload: expect.objectContaining({
          status: BookingStatus.PENDING,
          currency: 'BYN',
          totalPrice: '50.00',
        }),
      },
    });
  });

  it('publishes a move as rescheduled, with the state before and the old services total', async () => {
    const { service, published } = setup();
    const old = booking();
    const moved = booking({
      startAt: new Date('2026-09-25T10:00:00Z'),
      endAt: new Date('2026-09-25T11:00:00Z'),
    });
    await inTransaction(tx, () => service.edited(old, moved, actor));
    expect(published()).toHaveLength(1);
    const [event] = published();
    expect(event.type).toBe(BookingRescheduled);
    expect(event.input.data).toEqual({
      bookingId: old.id,
      before: {
        status: old.status,
        clientId: old.clientId,
        startAt: old.startAt.toISOString(),
        endAt: old.endAt.toISOString(),
        staffIds: ['anna'],
        serviceIds: ['haircut'],
        groupSessionId: null,
        partySize: 1,
      },
      changed: [BookingChange.TIME],
      previousServicesTotal: '50.00',
      after: expect.objectContaining({ servicesTotal: '50.00' }),
    });
    expect(event.input.audit.eventType).toBe(AuditEvent.BOOKING_UPDATED);
  });

  it('publishes an edit without a move as updated, and nothing when nothing changed', async () => {
    const { service, published } = setup();
    const old = booking();
    await inTransaction(tx, () => service.edited(old, booking(), actor));
    expect(published()).toHaveLength(0);
    await inTransaction(tx, () =>
      service.edited(
        old,
        booking({ item: { customPrice: new Prisma.Decimal('40.00') } }),
        actor,
      ),
    );
    const [event] = published();
    expect(event.type).toBe(BookingUpdated);
    expect(event.input.audit.payload).toMatchObject({
      changes: [{ field: 'customPrice', from: '-', to: '40.00' }],
      currency: 'BYN',
    });
  });

  it('journals a new line length in hours and minutes', async () => {
    const { service, published } = setup();
    await inTransaction(tx, () =>
      service.edited(
        booking({ item: { serviceDuration: 120 } }),
        booking({ item: { serviceDuration: 150 } }),
        actor,
      ),
    );
    const [event] = published();
    expect(event.input.data.changed).toEqual([BookingChange.DURATION]);
    expect(event.input.audit.payload.changes).toEqual([
      { field: 'serviceDuration', from: '2 ч', to: '2 ч 30 мин' },
    ]);
  });

  it('names new guests of a resource line in the journal', async () => {
    const { service, published } = setup();
    await inTransaction(tx, () =>
      service.edited(
        booking({ item: { people: 4 } }),
        booking({ item: { people: 6 } }),
        actor,
      ),
    );
    const [event] = published();
    expect(event.input.data.changed).toEqual([BookingChange.PEOPLE]);
    expect(event.input.audit.payload.changes).toEqual([
      { field: 'people', from: '4 человека', to: '6 человек' },
    ]);
  });

  it.each([
    [BookingStatus.CANCELLED, BookingStatus.CONFIRMED, BookingRestored],
    [BookingStatus.CANCELLED, BookingStatus.COMPLETED, BookingRestored],
    [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingConfirmed],
    [BookingStatus.CONFIRMED, BookingStatus.COMPLETED, BookingCompleted],
    [BookingStatus.CONFIRMED, BookingStatus.NO_SHOW, BookingStatusChanged],
    [BookingStatus.NO_SHOW, BookingStatus.CONFIRMED, BookingStatusChanged],
  ])('publishes exactly one event for %s -> %s', async (from, to, type) => {
    const { service, published } = setup();
    await inTransaction(tx, () =>
      service.statusChanged(booking({ status: from }), to, actor, null),
    );
    expect(published()).toHaveLength(1);
    const [event] = published();
    expect(event.type).toBe(type);
    expect(event.input.audit).toMatchObject({
      eventType: AuditEvent.BOOKING_STATUS_CHANGED,
      payload: { from, to },
    });
  });

  it('publishes a cancellation with the reason and the state before', async () => {
    const { service, published } = setup();
    const old = booking();
    await inTransaction(tx, () =>
      service.cancelled(old, actor, CancelledBy.STAFF, 'Болеет', []),
    );
    const [event] = published();
    expect(event.type).toBe(BookingCancelled);
    expect(event.input.data).toMatchObject({
      bookingId: old.id,
      reason: 'Болеет',
      before: expect.objectContaining({ status: BookingStatus.CONFIRMED }),
    });
    expect(event.input.audit).toMatchObject({
      eventType: AuditEvent.BOOKING_CANCELLED,
      payload: { cancelledBy: CancelledBy.STAFF, reason: 'Болеет' },
    });
  });
});
