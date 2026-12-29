import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { ClientBotMessage, Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotMessageDraft } from '../../client-bot/interfaces/client-bot-message-draft.interface.js';
import { SeriesNoticeClient } from '../interfaces/series-notice-client.interface.js';
import { defaultClientNotifications } from '../rules/client-notification-defaults.rules.js';
import { SeriesNoticeReader } from '../services/series-notice-reader.service.js';
import { SeriesNoticeService } from '../services/series-notice.service.js';
import { BookingMessageKind } from '../telegram/enums/booking-message-kind.enum.js';
import { BotMessageFailedSubscriber } from './bot-message-failed.subscriber.js';
import { GroupSeriesNoticeSender } from './group-series-notice-sender.subscriber.js';

/** Вера and Ирина are in the bot, Олег is not; Ирина has blocked it. */
const CLIENTS: SeriesNoticeClient[] = [
  {
    id: 'vera',
    firstName: 'Вера',
    lastName: 'Ткач',
    phone: '+375291110001',
    email: null,
  },
  {
    id: 'irina',
    firstName: 'Ирина',
    lastName: 'Лис',
    phone: '+375291110002',
    email: null,
  },
  {
    id: 'oleg',
    firstName: 'Олег',
    lastName: 'Бор',
    phone: '+375291110003',
    email: null,
  },
];
const IN_BOT = ['vera', 'irina'];

function setup() {
  const claimed = new Set<string>();
  const inbox = {
    claim: async ({ id }: { id: string }, consumer: string) => {
      const key = `${id}:${consumer}`;
      if (claimed.has(key)) return false;
      claimed.add(key);
      return true;
    },
  };
  const tx = {
    client: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        CLIENTS.find(({ id }) => id === where.id) ?? null,
    },
  };
  let isInside = false;
  /** One connection: a read past the open transaction would wait for another. */
  const db = {
    $transaction: async (run: (client: unknown) => unknown) => {
      isInside = true;
      try {
        return await run(tx);
      } finally {
        isInside = false;
      }
    },
    get client() {
      expect(isInside).toBe(false);
      return tx.client;
    },
  };
  const messages = new Map<string, ClientBotMessage>();
  const bot = {
    queue: vi.fn(async (draft: ClientBotMessageDraft) => {
      const id = draft.dedupeKey!;
      if (messages.has(id)) return null;
      messages.set(id, { ...draft, id } as unknown as ClientBotMessage);
      return id;
    }),
    find: async (id: string) => messages.get(id) ?? null,
    deliver: vi.fn(),
  };
  const sms: { phone: string; text: string }[] = [];
  const reader = new SeriesNoticeReader(testDb(db), {
    findForNotice: async (_id: string) => (
      expect(activeTransaction()?.client).toBe(isInside ? tx : undefined),
      {
        locationId: 'l1',
        serviceTitle: 'Хатха-йога',
        staffName: 'Анна',
        weekdays: [4],
        startMinute: 19 * 60,
        endsOn: null,
      }
    ),
  } as never);
  const locations = {
    profile: async () => ({ timezone: 'Europe/Minsk', salon: 'Студия' }),
    bookingPage: async () => ({ sms: 'klendo.by/b/studio', email: null }),
  };
  const series = new SeriesNoticeService(
    {
      get: async () => ({
        ...defaultClientNotifications('l1'),
        smsSeriesEnded: true,
      }),
    } as never,
    { find: async () => ({ provider: 'ROCKET_SMS', sender: 'S' }) } as never,
    locations as never,
    {
      enqueue: async (row: Prisma.SmsMessageUncheckedCreateInput) =>
        sms.push({ phone: row.phone, text: row.text }),
    } as never,
    {} as never,
    {
      ofClient: async (_location: string, { id }: { id: string }) =>
        IN_BOT.includes(id) ? { id: `chat-${id}` } : null,
    } as never,
    bot as never,
  );
  const sender = new GroupSeriesNoticeSender(
    testDb(db),
    inbox as never,
    reader,
    series,
  );
  const fallback = new BotMessageFailedSubscriber(
    testDb(db),
    inbox as never,
    bot as never,
    {} as never,
    locations as never,
    {} as never,
    {} as never,
    {} as never,
    reader,
    series,
    {} as never,
    {} as never,
  );
  return { sender, fallback, bot, messages, sms };
}

const ended = {
  id: 'e1',
  data: {
    seriesId: 'g1',
    clientIds: CLIENTS.map(({ id }) => id),
    fromStartAt: '2026-12-17T16:00:00.000Z',
    reason: 'Ремонт зала',
  },
} as never;

describe('a series event and the bot of the salon', () => {
  it('each client hears once by their own channel; the one who blocked the bot - by SMS', async () => {
    const { sender, fallback, bot, messages, sms } = setup();
    await sender.onEnded(ended);
    await sender.onEnded(ended);

    expect([...messages.values()]).toEqual([
      expect.objectContaining({
        chatId: 'chat-vera',
        kind: BookingMessageKind.SERIES_ENDED,
      }),
      expect.objectContaining({ chatId: 'chat-irina' }),
    ]);
    // The jobs of the messages send them: a series may have dozens of clients.
    expect(bot.deliver).not.toHaveBeenCalled();
    expect(sms.map(({ phone }) => phone)).toEqual(['+375291110003']);

    const [, blocked] = messages.keys();
    const failure = { id: 'e2', data: { messageId: blocked } } as never;
    await fallback.onFailed(failure);
    await fallback.onFailed(failure);
    expect(sms.map(({ phone }) => phone)).toEqual([
      '+375291110003',
      '+375291110002',
    ]);
    // Both texts tell the same series.
    expect(sms[1].text).toBe(sms[0].text);
  });

  it('the message remembers enough to tell the same by SMS', async () => {
    const { sender, messages } = setup();
    await sender.onEnded(ended);
    expect([...messages.values()][0].payload).toEqual({
      seriesId: 'g1',
      clientId: 'vera',
      fromStartAt: '2026-12-17T16:00:00.000Z',
      reason: 'Ремонт зала',
    });
  });
});
