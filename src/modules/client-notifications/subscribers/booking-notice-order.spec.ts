import {
  BookingChannel,
  BookingStatus,
  Prisma,
  StaffKind,
} from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import {
  BookingCancelled,
  BookingCreated,
  BookingRescheduled,
  BookingRestored,
  BookingUpdated,
} from '../../bookings/events/booking.events.js';
import { BookingEventOrigin } from '../../bookings/enums/booking-event-origin.enum.js';
import { expectOrderIndependent } from '../../domain-events/testing/expect-order-independent.js';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { fakeNoticeStore, knownRow } from '../testing/fake-notice-store.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { BookingNoticeDue } from '../events/client-notifications.events.js';
import { BookingNoticeScheduler } from './booking-notice-scheduler.subscriber.js';
import { BookingNoticeSender } from './booking-notice-sender.subscriber.js';

// Minsk is UTC+3. Every event is at day time, the visit is days ahead.
const T0 = new Date('2026-12-04T10:00:00Z');
const NOW = new Date('2026-12-04T10:30:00Z');
const START = new Date('2026-12-10T10:00:00Z');
const MOVED = new Date('2026-12-10T12:00:00Z');
const MOVED_AGAIN = new Date('2026-12-10T14:00:00Z');

type Step = {
  id: string;
  type: { type: string; version: number };
  version: number;
  role?: AuditActorRole;
  status: BookingStatus;
  startAt: Date;
  minute: number;
  origin?: BookingEventOrigin;
  staffId?: string;
};

function message(step: Step, from = T0) {
  return {
    id: step.id,
    type: step.type.type,
    version: step.type.version,
    occurredAt: new Date(from.getTime() + step.minute * 60_000).toISOString(),
    brandId: 'br1',
    locationId: 'l1',
    actor: { name: 'A', role: step.role ?? AuditActorRole.STAFF },
    subject: { type: 'BOOKING', id: 'b1', version: step.version },
    data: {
      bookingId: 'b1',
      ...(step.origin && { origin: step.origin }),
      after: {
        status: step.status,
        startAt: step.startAt.toISOString(),
        endAt: new Date(step.startAt.getTime() + 3_600_000).toISOString(),
        staffIds: [step.staffId ?? 's1'],
        serviceIds: [],
        groupSessionId: null,
        fromWaitlist: false,
        createdByUserId: null,
        partySize: 1,
        servicesTotal: '45.00',
      },
    },
  };
}

function booking(
  status: BookingStatus,
  startAt: Date,
  version: number,
  channel: BookingChannel = BookingChannel.MANUAL,
): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    status,
    startAt,
    endAt: new Date(startAt.getTime() + 3_600_000),
    version,
    channel,
    createdAt: T0,
    clientId: 'c1',
    clientPhone: '+375291112233',
    clientEmail: 'anna@example.com',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    notifyClient: true,
    cancellationReason: null,
    groupSessionId: null,
    fromWaitlist: false,
    createdByUserId: null,
    sessionCancelled: false,
    serviceTitle: 'Стрижка',
    staffNames: ['Ольга'],
    byAbonement: false,
    items: [
      {
        serviceTitle: 'Стрижка',
        stage: 0,
        staffId: 's1',
        staffName: 'Ольга',
        staffKind: StaffKind.PERSON,
        people: 1,
        serviceDuration: 60,
        hourly: false,
        customPrice: null,
        chargedPrice: new Prisma.Decimal('45.00'),
      },
    ],
  };
}

/**
 * The scheduler gets the events in the given order; every due event it published is then handed to
 * the sender, as the delayed queue would. What the client was sent and what the row says must not
 * depend on the order or on repeats. A run that has to wait for a missing creation event (the
 * sender throws) is retried after the rest, as the queue does.
 */
function scenario(options: {
  steps: Step[];
  current: NoticeBooking;
  initial?: ReturnType<typeof knownRow>;
  /** The client is in the bot of the salon. */
  inBot?: boolean;
  /** When the events happen and when the delayed queue looks for the last time. */
  from?: Date;
  now?: Date;
}) {
  const now = options.now ?? NOW;
  const channel = options.inBot
    ? ClientNoticeChannel.TELEGRAM
    : ClientNoticeChannel.SMS;
  const store = fakeNoticeStore();
  const locations = {
    profile: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
  };
  const bookings = {
    findForNotice: vi.fn().mockResolvedValue(options.current),
  };
  const scheduler = new BookingNoticeScheduler(
    testDb(store.db),
    store.inbox as never,
    store.notices,
    locations as never,
    bookings as never,
    {
      ofBooking: vi.fn(async () => (options.inBot ? { id: 'ch1' } : null)),
    } as never,
  );
  const emails = { queueCreated: vi.fn(), queueStatus: vi.fn() };
  const messenger = {
    queueEvent: vi.fn(async (..._args: unknown[]) => ({
      channel,
      messageId: null,
    })),
    channel: vi.fn(async () => channel),
  };
  const sender = new BookingNoticeSender(
    testDb(store.db),
    store.inbox as never,
    bookings as never,
    store.notices,
    emails as never,
    messenger as never,
    {
      get: vi.fn().mockResolvedValue(defaultClientNotifications('l1')),
    } as never,
    locations as never,
    { deliver: vi.fn() } as never,
  );

  return {
    events: options.steps.map((step) => message(step, options.from)),
    arrange: () => {
      store.reset();
      emails.queueCreated.mockClear();
      emails.queueStatus.mockClear();
      messenger.queueEvent.mockClear();
      if (options.initial) store.seed(options.initial);
      return Promise.resolve();
    },
    deliver: async (event: ReturnType<typeof message>) => {
      await scheduler.onBookingChanged(event);
      await drainDue();
    },
    read: async () => {
      await drainDue();
      const row = store.rows.get('b1');
      return {
        sent: [
          ...emails.queueCreated.mock.calls.map(() => 'email:CREATED'),
          ...emails.queueStatus.mock.calls.map(
            (call) => `email:${String(call[1])}`,
          ),
          ...messenger.queueEvent.mock.calls.map(
            (call) => `message:${String(call[1])}`,
          ),
        ].sort(),
        known: row && {
          status: row.knownStatus,
          startAt: row.knownStartAt?.toISOString() ?? null,
          version: row.knownVersion,
          dueAt: row.dueAt,
        },
      };
    },
  };

  /** The delayed queue at NOW: every published due event, the stale ones do nothing. */
  async function drainDue() {
    const dueEvents = store.publisher.published
      .filter((event) => event.type === BookingNoticeDue.type)
      .map((event, index) => ({
        id: `due-${index}`,
        type: BookingNoticeDue.type,
        version: BookingNoticeDue.version,
        occurredAt: now.toISOString(),
        brandId: 'br1',
        locationId: 'l1',
        actor: { name: 'S', role: AuditActorRole.SYSTEM },
        subject: { type: 'BOOKING', id: 'b1' },
        data: event.input.data as { bookingId: string; sendAt: string },
      }));
    for (const due of dueEvents) {
      // Handled once per due event of this run; a failure waits for the next drain.
      const key = `notice-due:${due.id}:${due.data.sendAt}`;
      if (store.handled.has(key)) continue;
      try {
        await sender.onDue(due, now);
        store.handled.add(key);
      } catch {
        // The creation event of an online booking is not recorded yet.
      }
    }
  }
}

describe('client notices do not depend on the order of events', () => {
  it('move, then cancellation of a booking the client knows: one cancellation', async () => {
    await expectOrderIndependent(
      scenario({
        steps: [
          {
            id: 'move',
            type: BookingRescheduled,
            version: 2,
            status: BookingStatus.CONFIRMED,
            startAt: MOVED,
            minute: 1,
          },
          {
            id: 'cancel',
            type: BookingCancelled,
            version: 3,
            status: BookingStatus.CANCELLED,
            startAt: MOVED,
            minute: 2,
          },
        ],
        current: booking(BookingStatus.CANCELLED, MOVED, 3),
        initial: knownRow(START, 1),
      }),
    );
  });

  it('cancellation, then restore: the client hears nothing (restore is told elsewhere)', async () => {
    await expectOrderIndependent(
      scenario({
        steps: [
          {
            id: 'cancel',
            type: BookingCancelled,
            version: 2,
            status: BookingStatus.CANCELLED,
            startAt: START,
            minute: 1,
          },
          {
            id: 'restore',
            type: BookingRestored,
            version: 3,
            status: BookingStatus.CONFIRMED,
            startAt: START,
            minute: 2,
          },
        ],
        current: booking(BookingStatus.CONFIRMED, START, 3),
        initial: knownRow(START, 1),
      }),
    );
  });

  it('created by staff, then moved: one confirmation with the final time', async () => {
    await expectOrderIndependent(
      scenario({
        steps: [
          {
            id: 'create',
            type: BookingCreated,
            version: 1,
            status: BookingStatus.CONFIRMED,
            startAt: START,
            minute: 1,
          },
          {
            id: 'move',
            type: BookingRescheduled,
            version: 2,
            status: BookingStatus.CONFIRMED,
            startAt: MOVED,
            minute: 2,
          },
        ],
        current: booking(BookingStatus.CONFIRMED, MOVED, 2),
      }),
    );
  });

  it('moved by the client, then by staff: the client knows what they saw, staff move is told', async () => {
    await expectOrderIndependent(
      scenario({
        steps: [
          {
            id: 'client-move',
            type: BookingRescheduled,
            version: 2,
            role: AuditActorRole.CLIENT,
            status: BookingStatus.CONFIRMED,
            startAt: MOVED,
            minute: 1,
          },
          {
            id: 'staff-move',
            type: BookingRescheduled,
            version: 3,
            status: BookingStatus.CONFIRMED,
            startAt: MOVED_AGAIN,
            minute: 2,
          },
        ],
        current: booking(BookingStatus.CONFIRMED, MOVED_AGAIN, 3),
        initial: knownRow(START, 1),
      }),
    );
  });

  it('booked online, then moved by staff: told the move from what the client saw', async () => {
    await expectOrderIndependent(
      scenario({
        steps: [
          {
            id: 'online',
            type: BookingCreated,
            version: 1,
            role: AuditActorRole.CLIENT,
            status: BookingStatus.CONFIRMED,
            startAt: START,
            minute: 1,
          },
          {
            id: 'staff-move',
            type: BookingRescheduled,
            version: 2,
            status: BookingStatus.CONFIRMED,
            startAt: MOVED,
            minute: 2,
          },
        ],
        current: booking(
          BookingStatus.CONFIRMED,
          MOVED,
          2,
          BookingChannel.PUBLIC_PAGE,
        ),
      }),
    );
  });

  it('a new trainer, then a new time of a group session: one message, about the move', async () => {
    const moved = booking(BookingStatus.CONFIRMED, MOVED, 3);
    const run = scenario({
      steps: [
        {
          id: 'trainer',
          type: BookingUpdated,
          version: 2,
          status: BookingStatus.CONFIRMED,
          startAt: START,
          minute: 1,
          origin: BookingEventOrigin.SESSION,
          staffId: 's2',
        },
        {
          id: 'move',
          type: BookingRescheduled,
          version: 3,
          status: BookingStatus.CONFIRMED,
          startAt: MOVED,
          minute: 2,
          origin: BookingEventOrigin.SESSION,
          staffId: 's2',
        },
      ],
      current: {
        ...moved,
        groupSessionId: 'gs1',
        items: [{ ...moved.items[0], staffId: 's2' }],
      },
      initial: knownRow(START, 1),
    });
    await expectOrderIndependent(run);
    expect((await run.read()).sent).toEqual([
      'email:RESCHEDULED',
      'message:STAFF_RESCHEDULED',
    ]);
  });

  it('booked and moved with a series: nothing of its own is sent', async () => {
    const run = scenario({
      steps: [
        {
          id: 'create',
          type: BookingCreated,
          version: 1,
          status: BookingStatus.CONFIRMED,
          startAt: START,
          minute: 1,
          origin: BookingEventOrigin.SERIES_MEMBER,
        },
        {
          id: 'move',
          type: BookingRescheduled,
          version: 2,
          status: BookingStatus.CONFIRMED,
          startAt: MOVED,
          minute: 2,
          origin: BookingEventOrigin.SERIES,
        },
      ],
      current: {
        ...booking(BookingStatus.CONFIRMED, MOVED, 2),
        groupSessionId: 'gs1',
      },
    });
    await expectOrderIndependent(run);
    expect((await run.read()).sent).toEqual([]);
  });

  it('moved with a series, then alone: only the last move is told', async () => {
    const run = scenario({
      steps: [
        {
          id: 'series-move',
          type: BookingRescheduled,
          version: 2,
          status: BookingStatus.CONFIRMED,
          startAt: MOVED,
          minute: 1,
          origin: BookingEventOrigin.SERIES,
        },
        {
          id: 'own-move',
          type: BookingRescheduled,
          version: 3,
          status: BookingStatus.CONFIRMED,
          startAt: MOVED_AGAIN,
          minute: 2,
        },
      ],
      current: booking(BookingStatus.CONFIRMED, MOVED_AGAIN, 3),
      initial: knownRow(START, 1),
    });
    await expectOrderIndependent(run);
    expect((await run.read()).sent).toEqual([
      'email:RESCHEDULED',
      'message:STAFF_RESCHEDULED',
    ]);
  });

  describe('at night', () => {
    // 22:00 in Minsk.
    const NIGHT = new Date('2026-12-04T19:00:00Z');
    const steps: Step[] = [
      {
        id: 'move',
        type: BookingRescheduled,
        version: 2,
        status: BookingStatus.CONFIRMED,
        startAt: MOVED,
        minute: 1,
      },
      {
        id: 'move-again',
        type: BookingRescheduled,
        version: 3,
        status: BookingStatus.CONFIRMED,
        startAt: MOVED_AGAIN,
        minute: 5,
      },
    ];
    const night = (inBot: boolean, now: Date) =>
      scenario({
        steps,
        current: booking(BookingStatus.CONFIRMED, MOVED_AGAIN, 3),
        initial: knownRow(START, 1),
        inBot,
        from: NIGHT,
        now,
      });

    it('the bot tells the last time before the morning', async () => {
      const run = night(true, new Date('2026-12-04T19:10:00Z'));
      await expectOrderIndependent(run);
      expect(await run.read()).toMatchObject({
        sent: ['email:RESCHEDULED', 'message:STAFF_RESCHEDULED'],
        known: { version: 3, dueAt: null },
      });
    });

    it('without the bot the changes meet in one message at 9:00', async () => {
      const morning = new Date('2026-12-05T06:00:00Z');
      const run = night(false, morning);
      await expectOrderIndependent(run);
      expect(await run.read()).toMatchObject({
        sent: ['email:RESCHEDULED', 'message:STAFF_RESCHEDULED'],
        known: { version: 3, dueAt: null },
      });
    });
  });
});
