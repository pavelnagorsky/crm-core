import {
  BookingStatus,
  ClientNoticeType,
  Prisma,
  SmsMessageKind,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { BookingChange } from '../../bookings/enums/booking-change.enum.js';
import { DomainEventMessage } from '../../domain-events/interfaces/domain-event-message.interface.js';
import { ReviewsFacade } from '../../reviews/reviews.facade.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { BookingEmailService } from '../services/booking-email.service.js';
import { BookingSmsService } from '../services/booking-sms.service.js';
import { DomainEventInbox } from '../../domain-events/services/domain-event-inbox.service.js';
import { ClientNotificationSettingsService } from '../services/client-notification-settings.service.js';
import { SmsBookingReader } from '../services/sms-booking-reader.service.js';
import { SmsLocationService } from '../services/sms-location.service.js';
import { BookingEventsSubscriber } from './booking-events.subscriber.js';

const tx = {} as Prisma.TransactionClient;
const NOW = new Date('2026-12-04T12:00:00Z');
const START = new Date('2026-12-06T10:00:00Z');
const BEFORE = {
  status: BookingStatus.CONFIRMED,
  startAt: '2026-12-05T10:00:00.000Z',
  endAt: '2026-12-05T11:00:00.000Z',
  staffIds: ['s1'],
  serviceIds: ['sv1'],
};

function booking(overrides: Partial<NoticeBooking> = {}): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    status: BookingStatus.CONFIRMED,
    startAt: START,
    endAt: new Date(START.getTime() + 3_600_000),
    createdAt: NOW,
    clientPhone: '+375291112233',
    clientEmail: 'anna@example.com',
    clientFirstName: 'Анна',
    clientLastName: 'Петрова',
    notifyClient: true,
    staffNames: ['Ольга'],
    items: [
      {
        serviceTitle: 'Стрижка',
        staffName: 'Ольга',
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
  row = defaultClientNotifications('l1') as ClientNotificationsRow,
  reviewsEnabled = true,
  reviewed = false,
} = {}) {
  const handled = new Set<string>();
  const db = {
    $transaction: vi.fn(
      async (run: (client: Prisma.TransactionClient) => unknown) => run(tx),
    ),
  };
  const inbox = {
    claim: vi.fn(
      async (_tx: unknown, message: { id: string }, consumer: string) => {
        const key = `${message.id}:${consumer}`;
        if (handled.has(key)) return false;
        handled.add(key);
        return true;
      },
    ),
  };
  const bookings = { findForNotice: vi.fn().mockResolvedValue(current) };
  const emails = {
    queueCreated: vi.fn(),
    queueStatus: vi.fn(),
    queueReviewRequest: vi.fn(),
  };
  const sms = { queueEvent: vi.fn(), queueReviewRequest: vi.fn() };
  const settings = { get: vi.fn().mockResolvedValue(row) };
  const locations = {
    reviewsEnabled: vi.fn().mockResolvedValue(reviewsEnabled),
  };
  const reviews = {
    findReviewedBookingIds: vi
      .fn()
      .mockResolvedValue(new Set(reviewed ? ['b1'] : [])),
  };
  const subscriber = new BookingEventsSubscriber(
    bookings as unknown as SmsBookingReader,
    db as unknown as DatabaseService,
    inbox as unknown as DomainEventInbox,
    emails as unknown as BookingEmailService,
    sms as unknown as BookingSmsService,
    settings as unknown as ClientNotificationSettingsService,
    locations as unknown as SmsLocationService,
    reviews as unknown as ReviewsFacade,
  );
  return { subscriber, emails, sms, inbox, db };
}

const nothingSent = (ctx: ReturnType<typeof setup>) => {
  expect(ctx.emails.queueCreated).not.toHaveBeenCalled();
  expect(ctx.emails.queueStatus).not.toHaveBeenCalled();
  expect(ctx.emails.queueReviewRequest).not.toHaveBeenCalled();
  expect(ctx.sms.queueEvent).not.toHaveBeenCalled();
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
      event('booking.created', { bookingId: 'b1', status }, role);

    it('an online booking: the email and the SMS, in one transaction', async () => {
      const ctx = setup();
      const message = created(BookingStatus.CONFIRMED);
      await ctx.subscriber.onCreated(message);
      expect(ctx.db.$transaction).toHaveBeenCalledTimes(1);
      expect(ctx.inbox.claim).toHaveBeenCalledWith(
        tx,
        message,
        'client-notifications.events',
      );
      expect(ctx.emails.queueCreated).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ id: 'b1' }),
      );
      expect(ctx.sms.queueEvent).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ id: 'b1' }),
        SmsMessageKind.SELF_BOOKED,
      );
    });

    it('a request gets its email; the SMS step skips it by status', async () => {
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
      expect(ctx.sms.queueEvent).toHaveBeenCalledTimes(1);
    });
  });

  describe('BookingRescheduled', () => {
    const moved = (role = AuditActorRole.CLIENT) =>
      event(
        'booking.rescheduled',
        {
          bookingId: 'b1',
          before: BEFORE,
          changed: [BookingChange.TIME],
          previousServicesTotal: '35.00',
        },
        role,
      );

    it('the client moved it: the email with the old time and price, and the SMS', async () => {
      const ctx = setup();
      await ctx.subscriber.onRescheduled(moved());
      expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
        tx,
        expect.objectContaining({ id: 'b1' }),
        'RESCHEDULED',
        {
          previousStartAt: new Date(BEFORE.startAt),
          previousServicesTotal: '35.00',
        },
      );
      expect(ctx.sms.queueEvent).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        SmsMessageKind.SELF_RESCHEDULED,
      );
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

  describe('BookingConfirmed', () => {
    const confirmed = (
      role = AuditActorRole.STAFF,
      status: BookingStatus = BookingStatus.PENDING,
    ) =>
      event(
        'booking.confirmed',
        { bookingId: 'b1', before: { ...BEFORE, status } },
        role,
      );

    it('staff confirmed a request: the email and the SMS', async () => {
      const ctx = setup();
      await ctx.subscriber.onConfirmed(confirmed());
      expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        'CONFIRMED',
      );
      expect(ctx.sms.queueEvent).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        SmsMessageKind.REQUEST_CONFIRMED,
      );
    });

    it('nothing when the client confirmed, it was not a request or it is no longer confirmed', async () => {
      const cases = [
        { ctx: setup(), e: confirmed(AuditActorRole.CLIENT) },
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
        },
        role,
      );
    const changed = (
      from: BookingStatus,
      to: BookingStatus = BookingStatus.CONFIRMED,
      role = AuditActorRole.STAFF,
    ) => event('booking.status-changed', { bookingId: 'b1', from, to }, role);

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
          tx,
          expect.objectContaining({ id: 'b1' }),
          'CONFIRMED',
        );
        expect(ctx.sms.queueEvent).not.toHaveBeenCalled();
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

  describe('BookingClientNoticeDue', () => {
    const notice = (
      type: ClientNoticeType,
      overrides: Partial<{
        previousStartAt: string | null;
        previousServicesTotal: string | null;
        cancellationReason: string | null;
      }> = {},
    ) =>
      event(
        'booking.client-notice-due',
        {
          bookingId: 'b1',
          notice: type,
          previousStartAt: null,
          previousServicesTotal: null,
          cancellationReason: null,
          ...overrides,
        },
        AuditActorRole.SYSTEM,
      );

    it('created: the email by the setting and the staff SMS', async () => {
      const on = setup();
      await on.subscriber.onClientNoticeDue(notice(ClientNoticeType.CREATED));
      expect(on.emails.queueCreated).toHaveBeenCalledTimes(1);
      expect(on.sms.queueEvent).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        SmsMessageKind.STAFF_CREATED,
      );

      const off = setup({
        row: { ...defaultClientNotifications('l1'), emailStaffCreated: false },
      });
      await off.subscriber.onClientNoticeDue(notice(ClientNoticeType.CREATED));
      expect(off.emails.queueCreated).not.toHaveBeenCalled();
      expect(off.sms.queueEvent).toHaveBeenCalledTimes(1);
    });

    it('rescheduled: the old time and total from the notice', async () => {
      const ctx = setup();
      await ctx.subscriber.onClientNoticeDue(
        notice(ClientNoticeType.RESCHEDULED, {
          previousStartAt: BEFORE.startAt,
          previousServicesTotal: '35.00',
        }),
      );
      expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        'RESCHEDULED',
        {
          previousStartAt: new Date(BEFORE.startAt),
          previousServicesTotal: '35.00',
        },
      );
      expect(ctx.sms.queueEvent).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        SmsMessageKind.STAFF_RESCHEDULED,
      );
    });

    it('cancelled: the reason, for a cancelled booking only', async () => {
      const ctx = setup({
        current: booking({ status: BookingStatus.CANCELLED }),
      });
      await ctx.subscriber.onClientNoticeDue(
        notice(ClientNoticeType.CANCELLED, {
          cancellationReason: 'Мастер заболел',
        }),
      );
      expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        'CANCELLED',
        { cancellationReason: 'Мастер заболел' },
      );
      expect(ctx.sms.queueEvent).toHaveBeenCalledWith(
        tx,
        expect.anything(),
        SmsMessageKind.STAFF_CANCELLED,
      );

      const restored = setup();
      await restored.subscriber.onClientNoticeDue(
        notice(ClientNoticeType.CANCELLED),
      );
      nothingSent(restored);
    });

    it('an outdated notice sends nothing', async () => {
      const cases = [
        // The visit started.
        {
          ctx: setup({
            current: booking({ startAt: new Date(NOW.getTime() - 1) }),
          }),
          e: notice(ClientNoticeType.CREATED),
        },
        // The client asked not to be told.
        {
          ctx: setup({ current: booking({ notifyClient: false }) }),
          e: notice(ClientNoticeType.CREATED),
        },
        // Cancelled since.
        {
          ctx: setup({ current: booking({ status: BookingStatus.CANCELLED }) }),
          e: notice(ClientNoticeType.CREATED),
        },
        // Moved back to the time the client knows.
        {
          ctx: setup({
            current: booking({ startAt: new Date(BEFORE.startAt) }),
          }),
          e: notice(ClientNoticeType.RESCHEDULED, {
            previousStartAt: BEFORE.startAt,
          }),
        },
        // A move without the old time.
        { ctx: setup(), e: notice(ClientNoticeType.RESCHEDULED) },
      ];
      for (const { ctx, e } of cases) {
        await ctx.subscriber.onClientNoticeDue(e);
        nothingSent(ctx);
      }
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
        tx,
        expect.objectContaining({ id: 'b1' }),
      );
      expect(ctx.sms.queueReviewRequest).toHaveBeenCalledWith(
        tx,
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
