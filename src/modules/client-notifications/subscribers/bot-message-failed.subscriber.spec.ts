import {
  BookingStatus,
  ClientBotMessage,
  SmsMessageKind,
  SmsReminderKind,
} from '@prisma/client';
import { ClientBotMessageFailed } from '../../client-bot/events/client-bot.events.js';
import { expectOrderIndependent } from '../../domain-events/testing/expect-order-independent.js';
import { NoticeBooking } from '../interfaces/notice-booking.interface.js';
import { ReminderChannelRule } from '../interfaces/reminder-channel-rule.interface.js';
import { reminderSchedule } from '../rules/sms-reminder.rules.js';
import { BookingReminderService } from '../services/booking-reminder.service.js';
import { BookingMessageKind } from '../telegram/enums/booking-message-kind.enum.js';
import { noticeBooking } from '../testing/notice-booking.fixture.js';
import { BotMessageFailedSubscriber } from './bot-message-failed.subscriber.js';

const NOW = new Date('2026-12-02T09:00:00Z');
const NIGHT = new Date('2026-12-04T20:10:00Z');

const RULE: ReminderChannelRule = {
  kind: SmsReminderKind.HOURS_BEFORE,
  days: null,
  time: null,
  hours: 3,
  enabled: true,
  telegram: true,
};

const failed = (messageId = 'm1', id = `e-${messageId}`) =>
  ({
    id,
    type: ClientBotMessageFailed.type,
    data: { messageId, kind: '', bookingId: 'b1' },
  }) as never;

function setup({
  booking = noticeBooking(),
  messages = [{}],
  sms = true,
  rule = RULE,
}: {
  booking?: NoticeBooking | null;
  messages?: Partial<ClientBotMessage>[];
  sms?: boolean;
  rule?: ReminderChannelRule;
} = {}) {
  const claimed = new Set<string>();
  const rows = new Map(
    messages.map((over, index) => {
      const row = {
        id: `m${index + 1}`,
        kind: BookingMessageKind.STAFF_BOOKED,
        bookingId: 'b1',
        payload: { startAt: '2026-12-05T12:00:00.000Z' },
        reminderKey: null,
        ...over,
      } as ClientBotMessage;
      return [row.id, row];
    }),
  );
  const locked = vi.fn();
  const db = {
    $transaction: (run: (tx: unknown) => unknown) =>
      run({ $executeRaw: locked, $queryRaw: locked }),
  };
  const locations = { profile: async () => ({ timezone: 'Europe/Minsk' }) };
  const queued: string[] = [];
  const smsService = {
    queueEvent: vi.fn(async (_tx: unknown, _booking: unknown, kind: string) => {
      if (sms) queued.push(kind);
      return sms;
    }),
  };
  const reminderSms = { queue: vi.fn().mockResolvedValue(sms) };
  const reach = { markNotReached: vi.fn() };
  const emails = { queueStatus: vi.fn() };
  const reminders = new BookingReminderService(
    db as never,
    {} as never,
    {} as never,
    { enabledRules: async () => [rule] } as never,
    locations as never,
    {} as never,
    {} as never,
  );
  const reader = { ofMessage: vi.fn().mockResolvedValue(null) };
  const subscriber = new BotMessageFailedSubscriber(
    db as never,
    {
      claim: async (_tx: unknown, { id }: { id: string }) => {
        if (claimed.has(id)) return false;
        claimed.add(id);
        return true;
      },
    } as never,
    { find: async (id: string) => rows.get(id) ?? null } as never,
    { findForNotice: async () => booking } as never,
    locations as never,
    smsService as never,
    reminders,
    reminderSms as never,
    reader as never,
    {} as never,
    reach as never,
    emails as never,
  );
  return {
    subscriber,
    sms: smsService,
    reminderSms,
    reach,
    emails,
    queued,
    claimed,
    locked,
  };
}

const reminderKey = reminderSchedule(noticeBooking(), [RULE], 'Europe/Minsk')[0]
  .reminderKey;
const reminder = { kind: BookingMessageKind.REMINDER, reminderKey };

describe('BotMessageFailedSubscriber', () => {
  it('the news goes by SMS, under the lock of the booking', async () => {
    const { subscriber, queued, reach, locked } = setup();
    await subscriber.onFailed(failed(), NOW);
    expect(locked).toHaveBeenCalled();
    expect(queued).toEqual([SmsMessageKind.STAFF_CREATED]);
    expect(reach.markNotReached).not.toHaveBeenCalled();
  });

  it('a repeated event sends nothing more', async () => {
    const { subscriber, queued } = setup();
    await subscriber.onFailed(failed(), NOW);
    await subscriber.onFailed(failed(), NOW);
    expect(queued).toHaveLength(1);
  });

  it('an SMS that cannot go leaves a mark: the client is not reached', async () => {
    const { subscriber, reach } = setup({ sms: false });
    await subscriber.onFailed(failed(), NOW);
    expect(reach.markNotReached).toHaveBeenCalledWith(
      'b1',
      expect.anything(),
      NOW,
    );
  });

  it.each([
    [
      'moved since then',
      noticeBooking({ startAt: new Date('2026-12-06T12:00:00Z') }),
    ],
    ['cancelled', noticeBooking({ status: BookingStatus.CANCELLED })],
    ['deleted', null],
  ])(
    'a visit %s: nothing goes and nobody is marked',
    async (_name, booking) => {
      const { subscriber, sms, reach } = setup({ booking });
      await subscriber.onFailed(failed(), NOW);
      expect(sms.queueEvent).not.toHaveBeenCalled();
      expect(reach.markNotReached).not.toHaveBeenCalled();
    },
  );

  it('what the client has done in the bot has no SMS and no mark', async () => {
    const { subscriber, sms, reach } = setup({
      booking: noticeBooking({ status: BookingStatus.PENDING }),
      messages: [{ kind: BookingMessageKind.REQUESTED }],
    });
    await subscriber.onFailed(failed(), NOW);
    expect(sms.queueEvent).not.toHaveBeenCalled();
    expect(reach.markNotReached).not.toHaveBeenCalled();
  });

  it('a restored visit has no SMS: the client is not reached', async () => {
    const { subscriber, sms, reach } = setup({
      messages: [{ kind: BookingMessageKind.RESTORED }],
    });
    await subscriber.onFailed(failed(), NOW);
    expect(sms.queueEvent).not.toHaveBeenCalled();
    expect(reach.markNotReached).toHaveBeenCalled();
  });

  it('a seat from the waitlist: without an SMS the email held back goes', async () => {
    const messages = [{ kind: BookingMessageKind.WAITLIST_ENROLLED }];
    const noSms = setup({ messages, sms: false });
    await noSms.subscriber.onFailed(failed(), NOW);
    expect(noSms.emails.queueStatus).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({ id: 'b1' }),
      'WAITLIST_ENROLLED',
    );
    const withSms = setup({ messages });
    await withSms.subscriber.onFailed(failed(), NOW);
    expect(withSms.emails.queueStatus).not.toHaveBeenCalled();
  });

  describe('a reminder', () => {
    it('goes by SMS with the same key when it is on for SMS', async () => {
      const { subscriber, reminderSms } = setup({ messages: [reminder] });
      const now = new Date('2026-12-05T09:01:00Z');
      await subscriber.onFailed(failed(), now);
      expect(reminderSms.queue.mock.calls[0][2]).toEqual([
        { sendAt: now, reminderKey },
      ]);
    });

    it('never turns into a paid one that the salon has switched off', async () => {
      const { subscriber, reminderSms, reach } = setup({
        messages: [reminder],
        rule: { ...RULE, enabled: false },
      });
      await subscriber.onFailed(failed(), new Date('2026-12-05T09:01:00Z'));
      expect(reminderSms.queue).not.toHaveBeenCalled();
      expect(reach.markNotReached).toHaveBeenCalled();
    });

    it('at night waits for the morning, and not past the visit', async () => {
      const late = setup({ messages: [reminder] });
      await late.subscriber.onFailed(failed(), NIGHT);
      expect(late.reminderSms.queue.mock.calls[0][2]).toEqual([
        { sendAt: new Date('2026-12-05T06:00:00Z'), reminderKey },
      ]);

      const startAt = new Date('2026-12-05T05:30:00Z');
      const early = setup({
        booking: noticeBooking({ startAt }),
        messages: [
          {
            kind: BookingMessageKind.REMINDER,
            payload: { startAt: startAt.toISOString() },
            reminderKey: reminderSchedule(
              { startAt, createdAt: noticeBooking().createdAt },
              [RULE],
              'Europe/Minsk',
            )[0].reminderKey,
          },
        ],
      });
      await early.subscriber.onFailed(failed(), NIGHT);
      expect(early.reminderSms.queue).not.toHaveBeenCalled();
      expect(early.reach.markNotReached).toHaveBeenCalled();
    });

    it('needs a phone', async () => {
      const { subscriber, reminderSms, reach } = setup({
        booking: noticeBooking({ clientPhone: null }),
        messages: [reminder],
      });
      await subscriber.onFailed(failed(), new Date('2026-12-05T09:01:00Z'));
      expect(reminderSms.queue).not.toHaveBeenCalled();
      expect(reach.markNotReached).toHaveBeenCalled();
    });
  });

  it('failures come in any order and more than once', async () => {
    const { subscriber, queued, claimed } = setup({
      messages: [
        // Told before staff moved the visit, and after.
        {
          kind: BookingMessageKind.STAFF_BOOKED,
          payload: { startAt: '2026-12-04T12:00:00.000Z' },
        },
        { kind: BookingMessageKind.STAFF_MOVED },
        // The visit was cancelled and restored.
        { kind: BookingMessageKind.STAFF_CANCELLED },
      ],
    });
    await expectOrderIndependent({
      events: ['m1', 'm2', 'm3'],
      arrange: async () => {
        queued.length = 0;
        claimed.clear();
      },
      deliver: (id) => subscriber.onFailed(failed(id), NOW),
      read: async () => [...queued],
    });
    expect(queued).toEqual([SmsMessageKind.STAFF_RESCHEDULED]);
  });
});
