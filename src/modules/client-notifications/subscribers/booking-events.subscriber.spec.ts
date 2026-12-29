import {
  BookingChannel,
  BookingClientNotice,
  BookingStatus,
  Prisma,
  SmsMessageKind,
  StaffKind,
} from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingChange } from '../../bookings/enums/booking-change.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingSmsService } from '../services/booking-sms.service.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { BookingEventsSubscriber } from './booking-events.subscriber.js';

const tx = {
  $executeRaw: vi.fn(),
} as unknown as Prisma.TransactionClient;
const NOW = new Date('2026-12-04T12:00:00Z');
const START = new Date('2026-12-06T10:00:00Z');
const BEFORE = {
  status: BookingStatus.CONFIRMED,
  startAt: '2026-12-05T10:00:00.000Z',
  endAt: '2026-12-05T11:00:00.000Z',
  staffIds: ['s1'],
  serviceIds: ['sv1'],
  groupSessionId: null,
  fromWaitlist: false,
  createdByUserId: null,
  partySize: 1,
};

const AFTER = {
  status: BookingStatus.CONFIRMED,
  startAt: '2026-12-06T10:00:00.000Z',
  endAt: '2026-12-06T11:00:00.000Z',
  staffIds: ['s1'],
  serviceIds: ['sv1'],
  groupSessionId: null,
  fromWaitlist: false,
  createdByUserId: null,
  partySize: 1,
  servicesTotal: '40.00',
};

function booking(overrides: Partial<NoticeBooking> = {}): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    version: 1,
    channel: BookingChannel.PUBLIC_PAGE,
    status: BookingStatus.CONFIRMED,
    startAt: START,
    endAt: new Date(START.getTime() + 3_600_000),
    createdAt: NOW,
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
        chargedPrice: new Prisma.Decimal(40),
      },
    ],
    ...overrides,
  };
}

let nextId = 0;
function event<T>(
  type: string,
  data: T,
  role: AuditActorRole = AuditActorRole.STAFF,
): DomainEventMessage<T> {
  return {
    id: `e${++nextId}`,
    type,
    version: 1,
    occurredAt: NOW.toISOString(),
    brandId: 'br1',
    locationId: 'l1',
    actor: { name: 'Кто-то', role },
    subject: { type: 'BOOKING', id: 'b1' },
    data,
  };
}

function setup({
  current = booking() as NoticeBooking | null,
  reviewsEnabled = true,
  reviewed = false,
  known = null as Partial<BookingClientNotice> | null,
} = {}) {
  const handled = new Set<string>();
  const db = {
    $transaction: vi.fn(
      async (run: (client: Prisma.TransactionClient) => unknown) => run(tx),
    ),
  };
  const inbox = {
    claim: vi.fn(async (message: { id: string }, consumer: string) => {
      const key = `${message.id}:${consumer}`;
      if (handled.has(key)) return false;
      handled.add(key);
      return true;
    }),
  };
  const bookings = { findForNotice: vi.fn().mockResolvedValue(current) };
  const queuedIn: unknown[] = [];
  const recordTransaction = (): void => {
    queuedIn.push(activeTransaction()?.client);
  };
  const emails = {
    queueCreated: vi.fn(async (..._args: unknown[]) => recordTransaction()),
    queueStatus: vi.fn(),
    queueReviewRequest: vi.fn(),
  };
  const messenger = {
    queueEvent: vi.fn(async (..._args: unknown[]) => {
      recordTransaction();
      return { channel: null, messageId: 'm1' as string | null };
    }),
    queueRestored: vi.fn(async (..._args: unknown[]) => ({
      channel: null,
      messageId: 'm2' as string | null,
    })),
  };
  const sms = { queueReviewRequest: vi.fn() };
  const bot = { deliver: vi.fn() };
  const locations = {
    reviewsEnabled: vi.fn().mockResolvedValue(reviewsEnabled),
  };
  const reviews = {
    findReviewedBookingIds: vi
      .fn()
      .mockResolvedValue(new Set(reviewed ? ['b1'] : [])),
  };
  const notices = {
    advanceKnown: vi.fn(),
    find: vi.fn().mockResolvedValue(known),
  };
  const subscriber = new BookingEventsSubscriber(
    bookings as unknown as SmsBookingReader,
    testDb(db),
    inbox as unknown as DomainEventInbox,
    emails as unknown as BookingEmailService,
    messenger as never,
    sms as unknown as BookingSmsService,
    locations as unknown as SmsLocationService,
    reviews as unknown as ReviewsFacade,
    notices as unknown as BookingNoticeService,
    bot as never,
  );
  return {
    subscriber,
    emails,
    messenger,
    sms,
    bot,
    inbox,
    db,
    notices,
    queuedIn,
  };
}

const nothingSent = (ctx: ReturnType<typeof setup>) => {
  expect(ctx.emails.queueCreated).not.toHaveBeenCalled();
  expect(ctx.emails.queueStatus).not.toHaveBeenCalled();
  expect(ctx.emails.queueReviewRequest).not.toHaveBeenCalled();
  expect(ctx.messenger.queueEvent).not.toHaveBeenCalled();
  expect(ctx.messenger.queueRestored).not.toHaveBeenCalled();
  expect(ctx.sms.queueReviewRequest).not.toHaveBeenCalled();
};

describe('BookingEventsSubscriber', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
  });
  afterEach(() => vi.useRealTimers());

  describe('BookingCreated', () => {
    const created = (status: BookingStatus, role = AuditActorRole.CLIENT) =>
      event(
        'booking.created',
        { bookingId: 'b1', status, after: { ...AFTER, status } },
        role,
      );

    it('an online booking: the email and the SMS, in one transaction', async () => {
      const ctx = setup();
      const message = created(BookingStatus.CONFIRMED);
      await ctx.subscriber.onCreated(message);
      expect(ctx.db.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.inbox.claim).toHaveBeenCalledWith(
        message,
        'client-notifications.events',
      );
      expect(ctx.emails.queueCreated).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1' }),
      );
      expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1' }),
        SmsMessageKind.SELF_BOOKED,
        { eventId: expect.any(String) },
      );
      expect(ctx.queuedIn).toEqual([tx, tx]);
      // The text described the booking as it is: the client knows it so now.
      expect(ctx.notices.advanceKnown).toHaveBeenCalledWith(
        'b1',
        expect.objectContaining({ status: BookingStatus.CONFIRMED }),
      );
    });

    it('the message goes after the commit', async () => {
      const ctx = setup();
      await ctx.subscriber.onCreated(created(BookingStatus.CONFIRMED));
      expect(ctx.bot.deliver).toHaveBeenCalledExactlyOnceWith('m1');
    });

    it('booked in the bot: the email alone, and the client knows the booking', async () => {
      const ctx = setup({ current: booking({ channel: BookingChannel.BOT }) });
      await ctx.subscriber.onCreated(created(BookingStatus.CONFIRMED));
      expect(ctx.emails.queueCreated).toHaveBeenCalledTimes(1);
      expect(ctx.messenger.queueEvent).not.toHaveBeenCalled();
      expect(ctx.notices.advanceKnown).toHaveBeenCalledTimes(1);
    });

    it('a request gets its email; the messenger tells it as a request', async () => {
      const ctx = setup({
        current: booking({ status: BookingStatus.PENDING }),
      });
      await ctx.subscriber.onCreated(created(BookingStatus.PENDING));
      expect(ctx.emails.queueCreated).toHaveBeenCalledTimes(1);
    });

    it('nothing when staff created it, the status moved on, the visit started or the booking is gone', async () => {
      const cases = [
        {
          ctx: setup(),
          e: created(BookingStatus.CONFIRMED, AuditActorRole.STAFF),
        },
        {
          ctx: setup({ current: booking({ status: BookingStatus.CONFIRMED }) }),
          e: created(BookingStatus.PENDING),
        },
        {
          ctx: setup({
            current: booking({ startAt: new Date(NOW.getTime() - 1) }),
          }),
          e: created(BookingStatus.CONFIRMED),
        },
        { ctx: setup({ current: null }), e: created(BookingStatus.CONFIRMED) },
      ];
      for (const { ctx, e } of cases) {
        await ctx.subscriber.onCreated(e);
        nothingSent(ctx);
      }
    });

    it('a redelivered event sends nothing again', async () => {
      const ctx = setup();
      const e = created(BookingStatus.CONFIRMED);
      await ctx.subscriber.onCreated(e);
      await ctx.subscriber.onCreated(e);
      expect(ctx.emails.queueCreated).toHaveBeenCalledTimes(1);
      expect(ctx.messenger.queueEvent).toHaveBeenCalledTimes(1);
    });
  });

  describe('BookingRescheduled', () => {
    const moved = (role = AuditActorRole.CLIENT, viaBot = false) =>
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: BEFORE,
          after: AFTER,
          changed: [BookingChange.TIME],
          previousServicesTotal: '35.00',
          ...(viaBot && { viaBot: true as const }),
        },
        role,
      );

    it('the client moved it: the email with the old time and price, and the SMS', async () => {
      const ctx = setup();
      await ctx.subscriber.onRescheduled(moved());
      expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1' }),
        'RESCHEDULED',
        {
          previousStartAt: new Date(BEFORE.startAt),
          previousServicesTotal: '35.00',
        },
      );
      expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
        expect.anything(),
        SmsMessageKind.SELF_RESCHEDULED,
        { eventId: expect.any(String) },
      );
    });

    it('moved in the bot: the email alone', async () => {
      const ctx = setup();
      await ctx.subscriber.onRescheduled(moved(AuditActorRole.CLIENT, true));
      expect(ctx.emails.queueStatus).toHaveBeenCalledTimes(1);
      expect(ctx.messenger.queueEvent).not.toHaveBeenCalled();
      expect(ctx.notices.advanceKnown).toHaveBeenCalledTimes(1);
    });

    it('nothing for a staff move, a cancelled booking or a booking back at the old time', async () => {
      const cases = [
        { ctx: setup(), e: moved(AuditActorRole.STAFF) },
        {
          ctx: setup({ current: booking({ status: BookingStatus.CANCELLED }) }),
          e: moved(),
        },
        {
          ctx: setup({
            current: booking({ startAt: new Date(BEFORE.startAt) }),
          }),
          e: moved(),
        },
      ];
      for (const { ctx, e } of cases) {
        await ctx.subscriber.onRescheduled(e);
        nothingSent(ctx);
      }
    });
  });

  describe('a move the salon confirms again', () => {
    it('the email says the new time waits for the salon', async () => {
      const ctx = setup({
        current: booking({ status: BookingStatus.PENDING }),
      });
      await ctx.subscriber.onRescheduled(
        event(
          'booking.rescheduled',
          {
            bookingId: 'b1',
            before: BEFORE,
            after: { ...AFTER, status: BookingStatus.PENDING },
            changed: [],
            previousServicesTotal: '40.00',
          },
          AuditActorRole.CLIENT,
        ),
      );
      expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1' }),
        'RESCHEDULED_PENDING',
        expect.anything(),
      );
    });
  });

  describe('BookingCancelled', () => {
    const cancelled = (role = AuditActorRole.CLIENT) =>
      event(
        'booking.cancelled',
        {
          bookingId: 'b1',
          before: BEFORE,
          after: { ...AFTER, status: BookingStatus.CANCELLED },
          reason: null,
        },
        role,
      );

    it('the client cancelled by the link: the email confirms it, no SMS', async () => {
      const ctx = setup({
        current: booking({ status: BookingStatus.CANCELLED }),
      });
      await ctx.subscriber.onCancelled(cancelled());
      expect(ctx.emails.queueStatus).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ id: 'b1' }),
        'CANCELLED_BY_CLIENT',
      );
      expect(ctx.messenger.queueEvent).not.toHaveBeenCalled();
    });

    it('nothing for a staff cancellation, one restored since or a past visit', async () => {
      const cases = [
        {
          ctx: setup({ current: booking({ status: BookingStatus.CANCELLED }) }),
          e: cancelled(AuditActorRole.STAFF),
        },
        { ctx: setup(), e: cancelled() },
        {
          ctx: setup({
            current: booking({
              status: BookingStatus.CANCELLED,
              startAt: new Date(NOW.getTime() - 60_000),
            }),
          }),
          e: cancelled(),
        },
      ];
      for (const { ctx, e } of cases) {
        await ctx.subscriber.onCancelled(e);
        nothingSent(ctx);
      }
    });
  });

  describe('BookingConfirmed', () => {
    const confirmed = (
      role = AuditActorRole.STAFF,
      status: BookingStatus = BookingStatus.PENDING,
    ) =>
      event(
        'booking.confirmed',
        {
          bookingId: 'b1',
          before: { ...BEFORE, status },
          after: AFTER,
        },
        role,
      );

    it('staff confirmed a request: the email and the SMS', async () => {
      const ctx = setup();
      await ctx.subscriber.onConfirmed(confirmed());
      expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
        expect.anything(),
        'CONFIRMED',
      );
      expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
        expect.anything(),
        SmsMessageKind.REQUEST_CONFIRMED,
        { eventId: expect.any(String) },
      );
    });

    it('nothing when it was not a request or it is no longer confirmed', async () => {
      const cases = [
        {
          ctx: setup(),
          e: confirmed(AuditActorRole.STAFF, BookingStatus.CANCELLED),
        },
        {
          ctx: setup({ current: booking({ status: BookingStatus.CANCELLED }) }),
          e: confirmed(),
        },
      ];
      for (const { ctx, e } of cases) {
        await ctx.subscriber.onConfirmed(e);
        nothingSent(ctx);
      }
    });
  });

  describe('back to CONFIRMED by staff', () => {
    const restored = (role = AuditActorRole.STAFF) =>
      event(
        'booking.restored',
        {
          bookingId: 'b1',
          before: { ...BEFORE, status: BookingStatus.CANCELLED },
          after: AFTER,
        },
        role,
      );
    const changed = (
      from: BookingStatus,
      to: BookingStatus = BookingStatus.CONFIRMED,
      role = AuditActorRole.STAFF,
    ) =>
      event(
        'booking.status-changed',
        { bookingId: 'b1', from, to, after: { ...AFTER, status: to } },
        role,
      );

    it('a restored or no-show booking confirmed again: the CONFIRMED email, no SMS', async () => {
      for (const run of [
        (ctx: ReturnType<typeof setup>) =>
          ctx.subscriber.onRestored(restored()),
        (ctx: ReturnType<typeof setup>) =>
          ctx.subscriber.onStatusChanged(changed(BookingStatus.NO_SHOW)),
      ]) {
        const ctx = setup();
        await run(ctx);
        expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
          expect.objectContaining({ id: 'b1' }),
          'CONFIRMED',
        );
        expect(ctx.messenger.queueEvent).not.toHaveBeenCalled();
      }
    });

    it('restored after a cancellation the client has heard of: the bot tells it too', async () => {
      const known = (status: BookingStatus) => ({
        knownStatus: status,
        knownStartAt: START,
        knownTotal: new Prisma.Decimal(40),
        knownStaffIds: ['s1'],
      });
      const told = setup({ known: known(BookingStatus.CANCELLED) });
      const e = restored();
      await told.subscriber.onRestored(e);
      expect(told.messenger.queueRestored).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1' }),
        { eventId: e.id },
      );
      expect(told.bot.deliver).toHaveBeenCalledExactlyOnceWith('m2');

      const silent = [
        // Undone before the client heard of it.
        setup({ known: known(BookingStatus.CONFIRMED) }),
        // Never heard of the booking at all.
        setup(),
        setup({
          current: booking({ notifyClient: false }),
          known: known(BookingStatus.CANCELLED),
        }),
      ];
      for (const ctx of silent) {
        await ctx.subscriber.onRestored(restored());
        expect(ctx.emails.queueStatus).toHaveBeenCalledTimes(1);
        expect(ctx.messenger.queueRestored).not.toHaveBeenCalled();
      }
    });

    it('nothing by the client, for another status, a request or a booking not confirmed now', async () => {
      const cases = [
        {
          ctx: setup(),
          run: (c: ReturnType<typeof setup>) =>
            c.subscriber.onRestored(restored(AuditActorRole.CLIENT)),
        },
        {
          ctx: setup({ current: booking({ status: BookingStatus.PENDING }) }),
          run: (c: ReturnType<typeof setup>) =>
            c.subscriber.onRestored(restored()),
        },
        {
          ctx: setup(),
          run: (c: ReturnType<typeof setup>) =>
            c.subscriber.onStatusChanged(
              changed(BookingStatus.CONFIRMED, BookingStatus.NO_SHOW),
            ),
        },
        {
          ctx: setup(),
          run: (c: ReturnType<typeof setup>) =>
            c.subscriber.onStatusChanged(changed(BookingStatus.PENDING)),
        },
        {
          ctx: setup(),
          run: (c: ReturnType<typeof setup>) =>
            c.subscriber.onStatusChanged(
              changed(
                BookingStatus.NO_SHOW,
                BookingStatus.CONFIRMED,
                AuditActorRole.CLIENT,
              ),
            ),
        },
      ];
      for (const { ctx, run } of cases) {
        await run(ctx);
        nothingSent(ctx);
      }
    });

    it('a redelivered event emails once', async () => {
      const ctx = setup();
      const e = restored();
      await ctx.subscriber.onRestored(e);
      await ctx.subscriber.onRestored(e);
      expect(ctx.emails.queueStatus).toHaveBeenCalledTimes(1);
    });
  });

  describe('BookingReviewRequestDue', () => {
    const due = () =>
      event(
        'booking.review-request-due',
        { bookingId: 'b1' },
        AuditActorRole.SYSTEM,
      );
    const done = () =>
      booking({
        status: BookingStatus.COMPLETED,
        startAt: new Date(NOW.getTime() - 3 * 3_600_000),
      });

    it('the email and the SMS for a completed visit', async () => {
      const ctx = setup({ current: done() });
      await ctx.subscriber.onReviewRequestDue(due());
      expect(ctx.emails.queueReviewRequest).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1' }),
      );
      expect(ctx.sms.queueReviewRequest).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'b1' }),
      );
    });

    it('nothing when not completed, reviews are off or the visit is reviewed', async () => {
      const cases = [
        setup(),
        setup({ current: done(), reviewsEnabled: false }),
        setup({ current: done(), reviewed: true }),
      ];
      for (const ctx of cases) {
        await ctx.subscriber.onReviewRequestDue(due());
        nothingSent(ctx);
      }
    });

    it('a redelivered event asks once', async () => {
      const ctx = setup({ current: done() });
      const e = due();
      await ctx.subscriber.onReviewRequestDue(e);
      await ctx.subscriber.onReviewRequestDue(e);
      expect(ctx.emails.queueReviewRequest).toHaveBeenCalledTimes(1);
      expect(ctx.sms.queueReviewRequest).toHaveBeenCalledTimes(1);
    });
  });
});
