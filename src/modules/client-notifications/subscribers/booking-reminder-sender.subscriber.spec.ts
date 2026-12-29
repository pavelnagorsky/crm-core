import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { BookingReminderMoment } from '../interfaces/booking-reminder-moment.interface.js';
import { BookingMessageKind } from '../telegram/enums/booking-message-kind.enum.js';
import { noticeBooking } from '../testing/notice-booking.fixture.js';
import { BookingReminderSender } from './booking-reminder-sender.subscriber.js';

const AT = new Date('2026-12-05T09:00:00Z');
const event = {
  id: 'e1',
  data: { bookingId: 'b1', sendAt: AT.toISOString() },
} as never;

const moment = (
  reminderKey: string,
  sms: boolean,
  telegram: boolean,
): BookingReminderMoment => ({ reminderKey, sendAt: AT, sms, telegram });

function setup({
  due = [moment('k1', true, true)],
  chat = true,
  isSmsReady = true,
  phone = '+375291112233' as string | null,
}: {
  due?: BookingReminderMoment[];
  chat?: boolean;
  isSmsReady?: boolean;
  phone?: string | null;
} = {}) {
  const reminders = {
    find: async () => ({ bookingId: 'b1', sendAt: AT, reminderKey: 'k1' }),
    dueNow: async () => due,
    retryAt: vi.fn(),
    sync: vi.fn(),
  };
  const sms = { queue: vi.fn().mockResolvedValue(isSmsReady) };
  const bot = {
    queueMany: vi.fn(async (drafts: { reminderKey: string }[]) =>
      drafts.map(({ reminderKey }) => `m-${reminderKey}`),
    ),
    deliver: vi.fn(),
  };
  const sender = new BookingReminderSender(
    testDb({
      $transaction: (run: (tx: unknown) => unknown) =>
        run({ $executeRaw: vi.fn(), $queryRaw: vi.fn() }),
    }),
    { claim: async () => true } as never,
    reminders as never,
    {
      findForReminder: async () => noticeBooking({ clientPhone: phone }),
    } as never,
    { profile: async () => ({ timezone: 'Europe/Minsk' }) } as never,
    sms as never,
    { ofBooking: async () => (chat ? { id: 'chat1' } : null) } as never,
    bot as never,
  );
  const smsKeys = () =>
    sms.queue.mock.calls.flatMap(([, moments]) =>
      moments.map((one: BookingReminderMoment) => one.reminderKey),
    );
  return { sender, reminders, sms, bot, smsKeys };
}

describe('BookingReminderSender', () => {
  it('the bot first, and then no SMS of the same reminder', async () => {
    const { sender, bot, sms, reminders } = setup();
    await sender.onDue(event, AT);
    expect(bot.queueMany.mock.calls[0][0]).toEqual([
      expect.objectContaining({
        chatId: 'chat1',
        kind: BookingMessageKind.REMINDER,
        reminderKey: 'k1',
        dedupeKey: 'b1:k1',
        silent: false,
      }),
    ]);
    expect(bot.deliver).toHaveBeenCalledWith('m-k1');
    expect(sms.queue).not.toHaveBeenCalled();
    expect(reminders.sync).toHaveBeenCalled();
  });

  it('without a chat only those switched on for SMS go', async () => {
    const { sender, bot, smsKeys } = setup({
      chat: false,
      due: [moment('k1', true, true), moment('k2', false, true)],
    });
    await sender.onDue(event, AT);
    expect(bot.queueMany).not.toHaveBeenCalled();
    expect(smsKeys()).toEqual(['k1']);
  });

  it('a reminder off for Telegram goes by SMS to a client of the bot', async () => {
    const { sender, bot, smsKeys } = setup({
      due: [moment('k1', true, false), moment('k2', false, true)],
    });
    await sender.onDue(event, AT);
    expect(bot.deliver.mock.calls).toEqual([['m-k2']]);
    expect(smsKeys()).toEqual(['k1']);
  });

  it('waits for the SMS connection, the message of the bot goes at once', async () => {
    const { sender, reminders, bot } = setup({
      isSmsReady: false,
      due: [moment('k1', true, false), moment('k2', false, true)],
    });
    await sender.onDue(event, AT);
    expect(reminders.retryAt).toHaveBeenCalledWith(expect.anything(), {
      sendAt: new Date('2026-12-05T09:15:00Z'),
      reminderKey: 'k1',
    });
    expect(reminders.sync).not.toHaveBeenCalled();
    expect(bot.deliver).toHaveBeenCalledWith('m-k2');
  });

  it('has nowhere to send without a chat and a phone, and does not wait', async () => {
    const { sender, reminders, sms } = setup({ chat: false, phone: null });
    await sender.onDue(event, AT);
    expect(sms.queue).not.toHaveBeenCalled();
    expect(reminders.retryAt).not.toHaveBeenCalled();
    expect(reminders.sync).toHaveBeenCalled();
  });
});
