import {
  BookingClientNotice,
  BookingClientNoticeType,
  BookingStatus,
  Prisma,
  SmsMessageKind,
} from '@prisma/client';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { BookingNoticeService } from '../services/booking-notice.service.js';
import { BookingNoticeSender } from './booking-notice-sender.subscriber.js';

const NOW = new Date('2026-12-04T10:02:00Z');
const SEND_AT = NOW;
const START = new Date('2026-12-10T10:00:00Z');
const FROM = new Date('2026-12-09T10:00:00Z');

function visit(overrides: Partial<NoticeBooking> = {}): NoticeBooking {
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
    cancellationReason: null,
    staffNames: ['Ольга'],
    items: [],
    ...overrides,
  };
}

function row(
  type: BookingClientNoticeType,
  overrides: Partial<BookingClientNotice> = {},
): BookingClientNotice {
  return {
    bookingId: 'b1',
    type,
    sendAt: SEND_AT,
    fromStartAt: null,
    fromTotal: null,
    updatedAt: NOW,
    ...overrides,
  };
}

let nextId = 0;
const due = (sendAt: Date = SEND_AT) => ({
  id: `due${++nextId}`,
  type: 'client-notifications.booking-notice-due',
  version: 1,
  occurredAt: NOW.toISOString(),
  brandId: 'br1',
  locationId: 'l1',
  actor: { name: 'Система', role: AuditActorRole.SYSTEM },
  subject: { type: 'BOOKING', id: 'b1' },
  data: { bookingId: 'b1', sendAt: sendAt.toISOString() },
});

function setup({
  notice = null as BookingClientNotice | null,
  booking = visit() as NoticeBooking | null,
  settings = defaultClientNotifications('l1') as ClientNotificationsRow,
} = {}) {
  const rows = new Map<string, BookingClientNotice>(
    notice ? [[notice.bookingId, notice]] : [],
  );
  const handled = new Set<string>();
  const tx = {
    $executeRaw: vi.fn(),
    bookingClientNotice: {
      findUnique: vi.fn(
        async ({ where }: { where: { bookingId: string } }) =>
          rows.get(where.bookingId) ?? null,
      ),
      deleteMany: vi.fn(async ({ where }: { where: { bookingId: string } }) =>
        rows.delete(where.bookingId),
      ),
    },
  };
  const db = {
    $transaction: vi.fn(async (run: (client: typeof tx) => unknown) => run(tx)),
  };
  const inbox = {
    claim: vi.fn(async (_tx: unknown, message: { id: string }) => {
      if (handled.has(message.id)) return false;
      handled.add(message.id);
      return true;
    }),
  };
  const emails = { queueCreated: vi.fn(), queueStatus: vi.fn() };
  const sms = { queueEvent: vi.fn() };
  const sender = new BookingNoticeSender(
    db as never,
    inbox as never,
    { findForNotice: vi.fn().mockResolvedValue(booking) } as never,
    new BookingNoticeService(db as never, {} as never),
    emails as never,
    sms as never,
    { get: vi.fn().mockResolvedValue(settings) } as never,
  );
  return { sender, emails, sms, tx, rows };
}

const nothingSent = (ctx: ReturnType<typeof setup>) => {
  expect(ctx.emails.queueCreated).not.toHaveBeenCalled();
  expect(ctx.emails.queueStatus).not.toHaveBeenCalled();
  expect(ctx.sms.queueEvent).not.toHaveBeenCalled();
};

describe('BookingNoticeSender', () => {
  it('created: the email by the setting and the staff SMS; the notice is gone', async () => {
    const on = setup({ notice: row(BookingClientNoticeType.CREATED) });
    await on.sender.onDue(due(), NOW);
    expect(on.emails.queueCreated).toHaveBeenCalledWith(
      on.tx,
      expect.anything(),
    );
    expect(on.sms.queueEvent).toHaveBeenCalledWith(
      on.tx,
      expect.anything(),
      SmsMessageKind.STAFF_CREATED,
    );
    expect(on.rows.size).toBe(0);

    const off = setup({
      notice: row(BookingClientNoticeType.CREATED),
      settings: {
        ...defaultClientNotifications('l1'),
        emailStaffCreated: false,
      },
    });
    await off.sender.onDue(due(), NOW);
    expect(off.emails.queueCreated).not.toHaveBeenCalled();
    expect(off.sms.queueEvent).toHaveBeenCalledOnce();
  });

  it('rescheduled: the first start and total of the series', async () => {
    const ctx = setup({
      notice: row(BookingClientNoticeType.RESCHEDULED, {
        fromStartAt: FROM,
        fromTotal: new Prisma.Decimal('35'),
      }),
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
      ctx.tx,
      expect.anything(),
      'RESCHEDULED',
      { previousStartAt: FROM, previousServicesTotal: '35.00' },
    );
    expect(ctx.sms.queueEvent).toHaveBeenCalledWith(
      ctx.tx,
      expect.anything(),
      SmsMessageKind.STAFF_RESCHEDULED,
    );
  });

  it('cancelled: the reason of the booking, for a cancelled booking only', async () => {
    const ctx = setup({
      notice: row(BookingClientNoticeType.CANCELLED),
      booking: visit({
        status: BookingStatus.CANCELLED,
        cancellationReason: 'Мастер заболел',
      }),
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
      ctx.tx,
      expect.anything(),
      'CANCELLED',
      { cancellationReason: 'Мастер заболел' },
    );
    expect(ctx.sms.queueEvent).toHaveBeenCalledWith(
      ctx.tx,
      expect.anything(),
      SmsMessageKind.STAFF_CANCELLED,
    );

    const restored = setup({ notice: row(BookingClientNoticeType.CANCELLED) });
    await restored.sender.onDue(due(), NOW);
    nothingSent(restored);
    expect(restored.rows.size).toBe(0);
  });

  it('the event of an older send time does nothing: a later change has its own', async () => {
    const later = new Date(SEND_AT.getTime() + 60_000);
    const ctx = setup({
      notice: row(BookingClientNoticeType.CREATED, { sendAt: later }),
    });
    await ctx.sender.onDue(due(SEND_AT), NOW);
    nothingSent(ctx);
    expect(ctx.rows.size).toBe(1);
  });

  it('nothing without a notice, for a deleted booking or a notice that no longer applies', async () => {
    const cases = [
      setup(),
      setup({ notice: row(BookingClientNoticeType.CREATED), booking: null }),
      setup({
        notice: row(BookingClientNoticeType.CREATED),
        booking: visit({ startAt: new Date(NOW.getTime() - 1) }),
      }),
      setup({
        notice: row(BookingClientNoticeType.CREATED),
        booking: visit({ notifyClient: false }),
      }),
      setup({
        notice: row(BookingClientNoticeType.RESCHEDULED, {
          fromStartAt: START,
        }),
      }),
    ];
    for (const ctx of cases) {
      await ctx.sender.onDue(due(), NOW);
      nothingSent(ctx);
      expect(ctx.rows.size).toBe(0);
    }
  });

  it('a redelivered event sends once', async () => {
    const ctx = setup({ notice: row(BookingClientNoticeType.CREATED) });
    const event = due();
    await ctx.sender.onDue(event, NOW);
    ctx.rows.set('b1', row(BookingClientNoticeType.CREATED));
    await ctx.sender.onDue(event, NOW);
    expect(ctx.sms.queueEvent).toHaveBeenCalledOnce();
  });
});
