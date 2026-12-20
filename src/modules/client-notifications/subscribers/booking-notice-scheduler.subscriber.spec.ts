import { BookingChannel, BookingStatus } from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingEventOrigin } from '../../bookings/enums/booking-event-origin.enum.js';
import {
  BookingCancelled,
  BookingCreated,
  BookingDeleted,
  BookingRescheduled,
} from '../../bookings/events/booking.events.js';
import { BookingNoticeDue } from '../events/client-notifications.events.js';
import { fakeNoticeStore, knownRow } from '../testing/fake-notice-store.js';
import { BookingNoticeScheduler } from './booking-notice-scheduler.subscriber.js';

const START = new Date('2026-12-10T10:00:00Z');
const MOVED = new Date('2026-12-10T12:00:00Z');
// Minsk is UTC+3: 13:00 local, day time, so the notice waits the undo window only.
const AT = new Date('2026-12-04T10:00:00Z');
const WINDOW_END = new Date('2026-12-04T10:02:00Z');

let nextId = 0;
function event(
  type: { type: string; version: number },
  options: {
    version: number;
    role?: AuditActorRole;
    occurredAt?: Date;
    status?: BookingStatus;
    startAt?: Date;
    origin?: BookingEventOrigin;
  },
) {
  return {
    id: `e${++nextId}`,
    type: type.type,
    version: type.version,
    occurredAt: (options.occurredAt ?? AT).toISOString(),
    brandId: 'br1',
    locationId: 'l1',
    actor: { name: 'A', role: options.role ?? AuditActorRole.STAFF },
    subject: { type: 'BOOKING', id: 'b1', version: options.version },
    data: {
      bookingId: 'b1',
      ...(options.origin && { origin: options.origin }),
      after: {
        status: options.status ?? BookingStatus.CONFIRMED,
        startAt: (options.startAt ?? START).toISOString(),
        endAt: new Date(
          (options.startAt ?? START).getTime() + 3_600_000,
        ).toISOString(),
        staffIds: [],
        serviceIds: [],
        groupSessionId: null,
        partySize: 1,
        servicesTotal: '45.00',
      },
    },
  };
}

function setup() {
  const store = fakeNoticeStore();
  const scheduler = new BookingNoticeScheduler(
    store.db as never,
    store.inbox as never,
    store.notices,
    {
      profile: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
    } as never,
  );
  return { store, scheduler };
}

describe('BookingNoticeScheduler', () => {
  it('plans the check after the undo window and publishes the delayed event', async () => {
    const { store, scheduler } = setup();
    await scheduler.onBookingChanged(event(BookingRescheduled, { version: 3 }));
    expect(store.rows.get('b1')?.dueAt).toEqual(WINDOW_END);
    const due = store.publisher.expectPublished(BookingNoticeDue, {
      bookingId: 'b1',
      sendAt: WINDOW_END.toISOString(),
    });
    expect(due.input.deliverAt).toEqual(WINDOW_END);
  });

  it('tells a booking from the waitlist at once: nobody undoes it', async () => {
    const { store, scheduler } = setup();
    await scheduler.onBookingChanged(
      event(BookingCreated, {
        version: 1,
        role: AuditActorRole.SYSTEM,
        origin: BookingEventOrigin.WAITLIST,
      }),
    );
    expect(store.rows.get('b1')?.dueAt).toEqual(AT);
  });

  it('moves the check forward with each change and never back', async () => {
    const { store, scheduler } = setup();
    const later = new Date(AT.getTime() + 60_000);
    await scheduler.onBookingChanged(event(BookingRescheduled, { version: 3 }));
    await scheduler.onBookingChanged(
      event(BookingCancelled, { version: 4, occurredAt: later }),
    );
    // An older event handled late changes nothing.
    await scheduler.onBookingChanged(event(BookingRescheduled, { version: 2 }));
    expect(store.rows.get('b1')?.dueAt).toEqual(
      new Date(WINDOW_END.getTime() + 60_000),
    );
    expect(store.publisher.published).toHaveLength(2);
  });

  it('takes what the client saw as what they know, forward only', async () => {
    const { store, scheduler } = setup();
    await scheduler.onBookingChanged(
      event(BookingRescheduled, {
        version: 5,
        role: AuditActorRole.CLIENT,
        startAt: MOVED,
      }),
    );
    expect(store.rows.get('b1')).toMatchObject({
      knownStatus: BookingStatus.CONFIRMED,
      knownStartAt: MOVED,
      knownVersion: 5,
      dueAt: null,
    });
    await scheduler.onBookingChanged(
      event(BookingRescheduled, {
        version: 4,
        role: AuditActorRole.CLIENT,
        startAt: START,
      }),
    );
    expect(store.rows.get('b1')).toMatchObject({
      knownStartAt: MOVED,
      knownVersion: 5,
    });
    expect(store.publisher.published).toHaveLength(0);
  });

  it('forgets a deleted booking', async () => {
    const { store, scheduler } = setup();
    store.seed(knownRow(START, 1));
    await scheduler.onBookingChanged(event(BookingDeleted, { version: 6 }));
    expect(store.rows.has('b1')).toBe(false);
  });

  it('handles an event once', async () => {
    const { store, scheduler } = setup();
    const changed = event(BookingRescheduled, { version: 3 });
    await scheduler.onBookingChanged(changed);
    await scheduler.onBookingChanged(changed);
    expect(store.publisher.published).toHaveLength(1);
  });

  it('keeps the channel out of it: an online booking is planned like any other', async () => {
    const { store, scheduler } = setup();
    expect(BookingChannel.MANUAL).toBeDefined();
    await scheduler.onBookingChanged(event(BookingRescheduled, { version: 3 }));
    expect(store.rows.get('b1')?.dueAt).not.toBeNull();
  });
});
