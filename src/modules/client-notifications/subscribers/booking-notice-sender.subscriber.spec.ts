import {
  BookingChannel,
  BookingStatus,
  Prisma,
  SmsMessageKind,
  StaffKind,
} from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { fakeNoticeStore, knownRow } from '../testing/fake-notice-store.js';
import { BookingNoticeSender } from './booking-notice-sender.subscriber.js';

const NOW = new Date('2026-12-04T10:02:00Z');
const START = new Date('2026-12-10T10:00:00Z');
const FROM = new Date('2026-12-09T10:00:00Z');

function visit(overrides: Partial<NoticeBooking> = {}): NoticeBooking {
  return {
    id: 'b1',
    locationId: 'l1',
    status: BookingStatus.CONFIRMED,
    startAt: START,
    endAt: new Date(START.getTime() + 3_600_000),
    version: 5,
    channel: BookingChannel.MANUAL,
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
        chargedPrice: new Prisma.Decimal('45.00'),
      },
    ],
    ...overrides,
  };
}

let nextId = 0;
const due = (sendAt: Date = NOW) => ({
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
  row = { bookingId: 'b1', dueAt: NOW } as
    Parameters<ReturnType<typeof fakeNoticeStore>['seed']>[0] | null,
  booking = visit() as NoticeBooking | null,
  settings = defaultClientNotifications('l1') as ClientNotificationsRow,
  channel = null as ClientNoticeChannel | null,
} = {}) {
  const store = fakeNoticeStore();
  if (row) store.seed(row);
  const emails = { queueCreated: vi.fn(), queueStatus: vi.fn() };
  const messenger = {
    queueEvent: vi.fn(async (..._args: unknown[]) => ({
      channel: null as ClientNoticeChannel | null,
      messageId: null as string | null,
    })),
    channel: vi.fn(async () => channel),
  };
  const bot = { deliver: vi.fn() };
  const sender = new BookingNoticeSender(
    testDb(store.db),
    store.inbox as never,
    { findForNotice: vi.fn().mockResolvedValue(booking) } as never,
    store.notices,
    emails as never,
    messenger as never,
    { get: vi.fn().mockResolvedValue(settings) } as never,
    {
      profile: vi.fn().mockResolvedValue({ timezone: 'Europe/Minsk' }),
    } as never,
    bot as never,
  );
  return { sender, emails, messenger, bot, store };
}

type Ctx = ReturnType<typeof setup>;
const nothingSent = (ctx: Ctx) => {
  expect(ctx.emails.queueCreated).not.toHaveBeenCalled();
  expect(ctx.emails.queueStatus).not.toHaveBeenCalled();
  expect(ctx.messenger.queueEvent).not.toHaveBeenCalled();
};

describe('BookingNoticeSender', () => {
  it('confirms a booking the client has not heard of; afterwards they know it', async () => {
    const ctx = setup();
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueCreated).toHaveBeenCalledOnce();
    expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
      expect.anything(),
      SmsMessageKind.STAFF_CREATED,
      expect.objectContaining({ eventId: expect.any(String) }),
      NOW,
    );
    expect(ctx.store.rows.get('b1')).toMatchObject({
      knownStatus: BookingStatus.CONFIRMED,
      knownStartAt: START,
      knownVersion: 5,
      dueAt: null,
    });
    expect(ctx.store.rows.get('b1')?.knownTotal?.toFixed(2)).toBe('45.00');
  });

  it('tells a move from the time the client knows, with the old price', async () => {
    const ctx = setup({
      row: { ...knownRow(FROM, 2), dueAt: NOW },
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
      expect.anything(),
      'RESCHEDULED',
      { previousStartAt: FROM, previousServicesTotal: '45.00' },
    );
    expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
      expect.anything(),
      SmsMessageKind.STAFF_RESCHEDULED,
      expect.objectContaining({ eventId: expect.any(String) }),
      NOW,
    );
  });

  it('tells a cancellation with its reason', async () => {
    const ctx = setup({
      row: { ...knownRow(START, 2), dueAt: NOW },
      booking: visit({
        status: BookingStatus.CANCELLED,
        cancellationReason: 'Мастер заболел',
      }),
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
      expect.anything(),
      'CANCELLED',
      { cancellationReason: 'Мастер заболел' },
    );
  });

  it('skips the email when its switch is off, keeps the SMS', async () => {
    const ctx = setup({
      settings: {
        ...defaultClientNotifications('l1'),
        emailStaffCreated: false,
      },
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueCreated).not.toHaveBeenCalled();
    expect(ctx.messenger.queueEvent).toHaveBeenCalledOnce();
  });

  it('sends nothing when the client is not to be told, yet they know the booking after', async () => {
    const ctx = setup({
      row: { ...knownRow(FROM, 2), dueAt: NOW },
      booking: visit({ notifyClient: false }),
    });
    await ctx.sender.onDue(due(), NOW);
    nothingSent(ctx);
    expect(ctx.store.rows.get('b1')).toMatchObject({
      knownStartAt: START,
      knownVersion: 5,
      dueAt: null,
    });
  });

  it('sends nothing when the booking is as the client knows it (a move undone)', async () => {
    const ctx = setup({
      row: { ...knownRow(START, 2), dueAt: NOW },
    });
    await ctx.sender.onDue(due(), NOW);
    nothingSent(ctx);
    expect(ctx.store.rows.get('b1')?.dueAt).toBeNull();
  });

  it('does nothing for an event of an older due time', async () => {
    const ctx = setup({
      row: { bookingId: 'b1', dueAt: new Date(NOW.getTime() + 60_000) },
    });
    await ctx.sender.onDue(due(NOW), NOW);
    nothingSent(ctx);
    expect(ctx.store.rows.get('b1')?.dueAt).not.toBeNull();
  });

  it('does nothing without a plan', async () => {
    const ctx = setup({ row: { bookingId: 'b1', dueAt: null } });
    await ctx.sender.onDue(due(), NOW);
    nothingSent(ctx);
  });

  it('forgets a deleted booking', async () => {
    const ctx = setup({ booking: null });
    await ctx.sender.onDue(due(), NOW);
    nothingSent(ctx);
    expect(ctx.store.rows.has('b1')).toBe(false);
  });

  it('says nothing about a visit that has started', async () => {
    const ctx = setup({
      row: { ...knownRow(FROM, 2), dueAt: NOW },
      booking: visit({ startAt: new Date('2026-12-04T09:00:00Z') }),
    });
    await ctx.sender.onDue(due(), NOW);
    nothingSent(ctx);
  });

  it('waits for the creation event of an online booking: the queue tries again', async () => {
    const ctx = setup({
      booking: visit({ channel: BookingChannel.PUBLIC_PAGE }),
    });
    await expect(ctx.sender.onDue(due(), NOW)).rejects.toThrow(
      /not recorded yet/,
    );
    nothingSent(ctx);
  });

  it('does not wait for the creation event once the visit has started', async () => {
    const ctx = setup({
      booking: visit({
        channel: BookingChannel.PUBLIC_PAGE,
        startAt: new Date('2026-12-04T09:00:00Z'),
      }),
    });
    await ctx.sender.onDue(due(), NOW);
    nothingSent(ctx);
    expect(ctx.store.rows.get('b1')?.dueAt).toBeNull();
  });

  it('handles an event once', async () => {
    const ctx = setup();
    const event = due();
    await ctx.sender.onDue(event, NOW);
    await ctx.sender.onDue(event, NOW);
    expect(ctx.emails.queueCreated).toHaveBeenCalledOnce();
  });
});

describe('BookingNoticeSender: at night', () => {
  // 22:02 in Minsk.
  const NIGHT = new Date('2026-12-04T19:02:00Z');
  const MORNING = new Date('2026-12-05T06:00:00Z');
  const moved = { ...knownRow(FROM, 2), dueAt: NIGHT };

  it('tells a client of the bot at once, the email with it', async () => {
    const ctx = setup({ row: moved, channel: ClientNoticeChannel.TELEGRAM });
    ctx.messenger.queueEvent.mockResolvedValue({
      channel: ClientNoticeChannel.TELEGRAM,
      messageId: 'm1',
    });
    await ctx.sender.onDue(due(NIGHT), NIGHT);
    expect(ctx.bot.deliver).toHaveBeenCalledExactlyOnceWith('m1');
    expect(ctx.emails.queueStatus).toHaveBeenCalledTimes(1);
    expect(ctx.store.rows.get('b1')).toMatchObject({
      knownStartAt: START,
      dueAt: null,
    });
  });

  it('waits for the morning when the chat is gone: the client still knows the old time', async () => {
    const ctx = setup({ row: moved, channel: ClientNoticeChannel.SMS });
    await ctx.sender.onDue(due(NIGHT), NIGHT);
    nothingSent(ctx);
    expect(ctx.store.rows.get('b1')).toMatchObject({
      knownStartAt: FROM,
      dueAt: MORNING,
    });
    await ctx.sender.onDue(due(MORNING), MORNING);
    expect(ctx.messenger.queueEvent).toHaveBeenCalledTimes(1);
  });

  it('a clock a moment behind does not take the morning check for the night', async () => {
    const ctx = setup({ row: { ...moved, dueAt: MORNING } });
    await ctx.sender.onDue(due(MORNING), new Date(MORNING.getTime() - 50));
    expect(ctx.messenger.queueEvent).toHaveBeenCalledTimes(1);
  });
});

describe('BookingNoticeSender: a group session', () => {
  it('cancelled with its session: the texts of the session', async () => {
    const ctx = setup({
      row: { ...knownRow(START, 2), dueAt: NOW },
      booking: visit({
        status: BookingStatus.CANCELLED,
        cancellationReason: 'Тренер заболел',
        groupSessionId: 'gs1',
        sessionCancelled: true,
      }),
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
      expect.anything(),
      'SESSION_CANCELLED',
      { cancellationReason: 'Тренер заболел' },
    );
    expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
      expect.anything(),
      SmsMessageKind.SESSION_CANCELLED,
      expect.objectContaining({ eventId: expect.any(String) }),
      NOW,
    );
  });

  it('another trainer: told once, afterwards the client knows them', async () => {
    const ctx = setup({
      row: { ...knownRow(START, 2), knownStaffIds: ['old'], dueAt: NOW },
      booking: visit({ groupSessionId: 'gs1' }),
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
      expect.anything(),
      'STAFF_CHANGED',
    );
    expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
      expect.anything(),
      SmsMessageKind.SESSION_STAFF_CHANGED,
      expect.objectContaining({ eventId: expect.any(String) }),
      NOW,
    );
    expect(ctx.store.rows.get('b1')?.knownStaffIds).toEqual(['s1']);
  });
});

describe('BookingNoticeSender: a seat from the waitlist', () => {
  const fromWaitlist = visit({
    channel: BookingChannel.PUBLIC_PAGE,
    groupSessionId: 'gs1',
    fromWaitlist: true,
  });

  it('tells the guest by SMS that a seat freed up, without waiting for the online creation', async () => {
    const ctx = setup({ booking: fromWaitlist });
    ctx.messenger.queueEvent.mockResolvedValue({
      channel: ClientNoticeChannel.SMS,
      messageId: null,
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.messenger.queueEvent).toHaveBeenCalledWith(
      expect.anything(),
      SmsMessageKind.WAITLIST_ENROLLED,
      expect.objectContaining({ eventId: expect.any(String) }),
      NOW,
    );
    expect(ctx.emails.queueStatus).not.toHaveBeenCalled();
    expect(ctx.emails.queueCreated).not.toHaveBeenCalled();
    expect(ctx.store.rows.get('b1')?.knownVersion).toBe(5);
  });

  it('sends the email when the SMS does not go', async () => {
    const ctx = setup({ booking: fromWaitlist });
    ctx.messenger.queueEvent.mockResolvedValue({
      channel: null,
      messageId: null,
    });
    await ctx.sender.onDue(due(), NOW);
    expect(ctx.emails.queueStatus).toHaveBeenCalledWith(
      expect.anything(),
      'WAITLIST_ENROLLED',
    );
  });
});
