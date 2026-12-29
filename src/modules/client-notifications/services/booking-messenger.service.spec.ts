import {
  BookingStatus,
  ClientBotChat,
  Prisma,
  SmsMessageKind,
} from '@prisma/client';
import { inTransaction } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientNoticeChannel } from '../enums/client-notice-channel.enum.js';
import { ClientNotificationsRow } from '../interfaces/client-notifications-row.interface.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { noticeBooking } from '../testing/notice-booking.fixture.js';
import { BookingMessageKind } from '../telegram/enums/booking-message-kind.enum.js';
import { BookingMessengerService } from './booking-messenger.service.js';

const DAY = new Date('2026-12-02T09:00:00Z');
const NIGHT = new Date('2026-12-02T20:10:00Z');
const tx = {} as Prisma.TransactionClient;

const known = (over: Partial<KnownBooking> = {}): KnownBooking => ({
  status: BookingStatus.CONFIRMED,
  startAt: new Date('2026-12-04T12:00:00Z'),
  total: new Prisma.Decimal(40),
  staffIds: ['s1'],
  ...over,
});

function setup({
  chat = true,
  row = {},
  sms = true,
}: {
  chat?: boolean;
  row?: Partial<ClientNotificationsRow>;
  sms?: boolean;
} = {}) {
  const chats = {
    ofBooking: vi
      .fn()
      .mockResolvedValue(chat ? ({ id: 'chat1' } as ClientBotChat) : null),
  };
  const bot = { queue: vi.fn().mockResolvedValue('m1') };
  const smsService = {
    queueEvent: vi.fn().mockResolvedValue(sms),
    canQueue: vi.fn().mockResolvedValue(sms),
  };
  const messages = { deleteWaitingEvents: vi.fn() };
  const service = new BookingMessengerService(
    chats as never,
    bot as never,
    {
      get: async () => ({ ...defaultClientNotifications('l1'), ...row }),
    } as never,
    { profile: async () => ({ timezone: 'Europe/Minsk' }) } as never,
    smsService as never,
    messages as never,
  );
  return { service, chats, bot, sms: smsService, messages };
}

describe('BookingMessengerService', () => {
  it('a client of the bot hears there, and there only', async () => {
    const { service, bot, sms, messages } = setup();
    const told = await inTransaction(tx, () =>
      service.queueEvent(
        noticeBooking(),
        SmsMessageKind.STAFF_RESCHEDULED,
        { eventId: 'e1', known: known() },
        DAY,
      ),
    );
    expect(told).toEqual({
      channel: ClientNoticeChannel.TELEGRAM,
      messageId: 'm1',
    });
    expect(sms.queueEvent).not.toHaveBeenCalled();
    // An older SMS waiting for the morning would tell the old time.
    expect(messages.deleteWaitingEvents).toHaveBeenCalledWith('b1');
    expect(bot.queue).toHaveBeenCalledWith(
      {
        chatId: 'chat1',
        kind: BookingMessageKind.STAFF_MOVED,
        bookingId: 'b1',
        payload: {
          startAt: '2026-12-05T12:00:00.000Z',
          previousStartAt: '2026-12-04T12:00:00.000Z',
        },
        dedupeKey: 'e1:BOOKING_STAFF_MOVED:c1',
        silent: false,
        expiresAt: new Date('2026-12-05T12:00:00Z'),
      },
      DAY,
    );
  });

  it('at night the message makes no sound', async () => {
    const { service, bot } = setup();
    await inTransaction(tx, () =>
      service.queueEvent(
        noticeBooking(),
        SmsMessageKind.STAFF_CREATED,
        { eventId: 'e1' },
        NIGHT,
      ),
    );
    expect(bot.queue.mock.calls[0][0]).toMatchObject({ silent: true });
  });

  it.each([
    ['without a chat', { chat: false }],
    [
      'with the event off for Telegram',
      { row: { telegramStaffCreated: false } },
    ],
  ])('%s the event goes by SMS as before', async (_name, options) => {
    const { service, bot, sms } = setup(options);
    const booking = noticeBooking();
    expect(
      await inTransaction(tx, () =>
        service.queueEvent(
          booking,
          SmsMessageKind.STAFF_CREATED,
          { eventId: 'e1' },
          DAY,
        ),
      ),
    ).toEqual({ channel: ClientNoticeChannel.SMS, messageId: null });
    expect(sms.queueEvent).toHaveBeenCalledWith(
      booking,
      SmsMessageKind.STAFF_CREATED,
    );
    expect(bot.queue).not.toHaveBeenCalled();
  });

  it('tells that no channel took it', async () => {
    const { service } = setup({ chat: false, sms: false });
    expect(
      await inTransaction(tx, () =>
        service.queueEvent(
          noticeBooking(),
          SmsMessageKind.STAFF_CREATED,
          { eventId: 'e1' },
          DAY,
        ),
      ),
    ).toEqual({ channel: null, messageId: null });
  });

  it('the answer to a request goes whatever the switches say', async () => {
    const row = {
      telegramStaffCancelled: false,
      telegramSessionCancelled: false,
    };
    const channel = (
      kind: Parameters<BookingMessengerService['channel']>[1],
      status: BookingStatus,
      before: BookingStatus | null,
    ) =>
      setup({ row, sms: false }).service.channel(
        noticeBooking({ status }),
        kind,
        before && known({ status: before }),
        DAY,
      );
    const { CONFIRMED, CANCELLED, PENDING } = BookingStatus;
    const { TELEGRAM } = ClientNoticeChannel;
    expect(
      await channel(SmsMessageKind.REQUEST_CONFIRMED, CONFIRMED, null),
    ).toBe(TELEGRAM);
    expect(
      await channel(SmsMessageKind.STAFF_CANCELLED, CANCELLED, PENDING),
    ).toBe(TELEGRAM);
    expect(
      await channel(SmsMessageKind.SESSION_CANCELLED, CANCELLED, PENDING),
    ).toBe(TELEGRAM);
    // A cancelled visit is not an answer: the salon has switched it off.
    expect(
      await channel(SmsMessageKind.STAFF_CANCELLED, CANCELLED, CONFIRMED),
    ).toBeNull();
  });

  it('a restored visit: the bot only, whatever the switches say', async () => {
    const restored = (options: Parameters<typeof setup>[0], over = {}) => {
      const ctx = setup(options);
      return inTransaction(tx, () =>
        ctx.service.queueRestored(noticeBooking(over), { eventId: 'e1' }, DAY),
      ).then((told) => ({ ...ctx, told }));
    };
    const { told, bot } = await restored({
      row: { telegramStaffCreated: false },
    });
    expect(told).toEqual({
      channel: ClientNoticeChannel.TELEGRAM,
      messageId: 'm1',
    });
    expect(bot.queue.mock.calls[0][0]).toMatchObject({
      kind: BookingMessageKind.RESTORED,
      dedupeKey: 'e1:BOOKING_RESTORED:c1',
    });
    const nobody = await restored({ chat: false });
    expect(nobody.told).toEqual({ channel: null, messageId: null });
    expect(nobody.sms.queueEvent).not.toHaveBeenCalled();
    const again = await restored({}, { status: BookingStatus.CANCELLED });
    expect(again.told.channel).toBeNull();
  });

  it('`channel` agrees with `queueEvent`', async () => {
    const cases = [
      setup(),
      setup({ chat: false }),
      setup({ chat: false, sms: false }),
    ];
    for (const { service } of cases) {
      const booking = noticeBooking();
      const kind = SmsMessageKind.STAFF_CREATED;
      const told = await inTransaction(tx, () =>
        service.queueEvent(booking, kind, { eventId: 'e1' }, DAY),
      );
      expect(await service.channel(booking, kind, null, DAY)).toBe(
        told.channel,
      );
    }
  });

  it('does not ask for a chat when the message is out of date', async () => {
    const { service, chats } = setup({ sms: false });
    expect(
      await service.channel(
        noticeBooking({ status: BookingStatus.CANCELLED }),
        SmsMessageKind.STAFF_CREATED,
        null,
        DAY,
      ),
    ).toBeNull();
    expect(chats.ofBooking).not.toHaveBeenCalled();
  });
});
