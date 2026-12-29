import { PrismaPg } from '@prisma/adapter-pg';
import {
  ClientBotAuthor,
  ClientBotConversation,
  ClientBotConversationStatus,
  ClientBotMessageStatus,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { addSeconds, subDays, subMinutes } from 'date-fns';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { ClientBotEventType } from '../src/modules/client-bot/enums/client-bot-event-type.enum.js';
import { ClientBotMessageKind } from '../src/modules/client-bot/enums/client-bot-message-kind.enum.js';
import { ClientBotHistory } from '../src/modules/client-bot/services/client-bot-history.service.js';
import { ClientBotQuestions } from '../src/modules/client-bot/services/client-bot-questions.service.js';
import { ClientBotWords } from '../src/modules/client-bot/services/client-bot-words.service.js';
import { ClientDialogFilter } from '../src/modules/client-bot-conversations/enums/client-dialog-filter.enum.js';
import { ClientDialogs } from '../src/modules/client-bot-conversations/services/client-dialogs.service.js';
import { DialogChats } from '../src/modules/client-bot-conversations/services/dialog-chats.service.js';
import { ConversationStore } from '../src/modules/client-bot-conversations/services/conversation-store.service.js';
import { WordsLeft } from '../src/modules/client-bot-conversations/services/words-left.service.js';

/**
 * Talks of clients with people of the salon against a real PostgreSQL: which words go back to the bot, one open question
 * a chat, the order and the last messages of the list, the cleanup. Rows are committed and go away with the brand. Needs
 * a migrated database in TEST_DATABASE_URL.
 */
const url = process.env.TEST_DATABASE_URL;
const { CLIENT, BOT, STAFF } = ClientBotAuthor;
const { WAITING, HUMAN } = ClientBotConversationStatus;
const MARK = 'client conversations e2e';
const T0 = new Date('2026-12-20T09:00:00Z');
const at = (seconds: number) => addSeconds(T0, seconds);

describe.skipIf(!url)('Talks of clients with the salon', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  const words = new WordsLeft(
    new ClientBotQuestions(testDb(db)),
    new ClientBotWords(testDb(db)),
  );
  const timers = { send: vi.fn(async () => undefined) };
  const cards = { refreshSource: vi.fn(async () => undefined) };
  const schedules = {
    of: async () => ({
      hours: { week: [], overrides: [] },
      timezone: 'Europe/Minsk',
    }),
    byLocation: async () => new Map(),
  };
  const store = new ConversationStore(
    testDb(db),
    schedules as never,
    timers as never,
    cards as never,
  );

  let brandId: string;
  let botId: string;
  let locationId: string;
  let chatId: string;
  let person = 0n;

  beforeAll(async () => {
    brandId = (await db.brand.create({ data: { name: MARK } })).id;
    const location = await db.location.create({
      data: {
        brandId,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    locationId = location.id;
    const bot = await db.clientBot.create({
      data: {
        brandId,
        telegramBotId: BigInt(Date.now()),
        username: 'conversations_e2e_bot',
        status: 'ACTIVE',
        activatedAt: T0,
        tokenCipher: 'none',
      },
    });
    botId = bot.id;
  });

  beforeEach(async () => {
    await db.clientBotChat.deleteMany({ where: { botId } });
    chatId = await chat('Анна', T0);
  });

  afterAll(async () => {
    await db.brand.deleteMany({ where: { name: MARK } });
    await db.$disconnect();
  });

  async function chat(name: string, lastMessageAt: Date): Promise<string> {
    const { id } = await db.clientBotChat.create({
      data: {
        botId,
        telegramUserId: ++person,
        name,
        lastMessageAt,
        locationId,
      },
    });
    return id;
  }

  const say = (
    author: ClientBotAuthor,
    text: string,
    createdAt: Date,
    over: Partial<Prisma.ClientBotMessageUncheckedCreateInput> = {},
  ) =>
    db.clientBotMessage.create({
      data: {
        chatId,
        author,
        kind:
          author === CLIENT
            ? ClientBotEventType.TEXT.toUpperCase()
            : ClientBotMessageKind.ANSWER,
        text,
        createdAt,
        telegramMessageId: Math.floor(Math.random() * 1e9),
        status:
          author === CLIENT
            ? ClientBotMessageStatus.RECEIVED
            : ClientBotMessageStatus.SENT,
        ...over,
      },
    });

  const talk = (
    over: Partial<Prisma.ClientBotConversationUncheckedCreateInput>,
  ) =>
    db.clientBotConversation.create({
      data: { chatId, locationId, status: HUMAN, createdAt: T0, ...over },
    });

  async function left(conversation: ClientBotConversation): Promise<string[]> {
    await db.$transaction((tx) =>
      inTransaction(tx, () => words.giveBack(conversation, at(600))),
    );
    const rows = await db.clientBotMessage.findMany({
      where: { chatId, status: ClientBotMessageStatus.UNANSWERED },
      orderBy: { createdAt: 'asc' },
    });
    return rows.map(({ text }) => text ?? '');
  }

  it('gives back what the person has not answered', async () => {
    await say(CLIENT, 'Есть ли парковка?', at(0));
    await say(STAFF, 'Да, во дворе', at(60));
    await say(CLIENT, 'А кофе?', at(120));
    await say(CLIENT, 'И запишите на завтра', at(130));
    expect(
      await left(await talk({ waitingSince: at(120), lastStaffAt: at(60) })),
    ).toEqual(['А кофе?', 'И запишите на завтра']);
  });

  it('gives back nothing when everything is answered', async () => {
    await say(CLIENT, 'Есть ли парковка?', at(0));
    await say(STAFF, 'Да, во дворе', at(60));
    expect(
      await left(await talk({ waitingSince: null, lastStaffAt: at(60) })),
    ).toEqual([]);
  });

  it('keeps one open question a chat however many calls come', async () => {
    const open = () =>
      store.open(
        { chatId, locationId, waitingSince: T0, now: T0 },
        async () => undefined,
      );
    const all = await Promise.all([open(), open(), open()]);
    expect(all.filter(Boolean)).toHaveLength(1);
  });

  it('lets one of two people take the question', async () => {
    const { id } = await talk({ status: WAITING, waitingSince: T0 });
    const take = (staffUserId: string) =>
      store.change(id, ({ status }) =>
        status === WAITING
          ? { status: HUMAN, lastStaffAt: at(staffUserId.length) }
          : null,
      );
    const both = await Promise.all([take('a'), take('bb')]);
    expect(both.filter(Boolean)).toHaveLength(1);
    expect((await store.find(id))?.version).toBe(1);
  });

  it('shows those who wait first, each with the last message seen by the client', async () => {
    const none = {
      contactsInBrand: async () => new Map(),
      contactsByPhone: async () => new Map(),
    };
    const dialogs = new ClientDialogs(
      new DialogChats(testDb(db), none as never),
      new ClientBotHistory(testDb(db)),
      { findById: async () => ({ brandId }) } as never,
      schedules as never,
      none as never,
      {} as never,
      { byId: async () => new Map() } as never,
      {} as never,
      {} as never,
    );
    await talk({ status: WAITING, waitingSince: T0 });
    await say(CLIENT, 'Первое', at(1));
    await say(CLIENT, 'Последнее', at(2));
    await say(BOT, 'Не дошло', at(3), { telegramMessageId: null });
    const waits = chatId;
    chatId = await chat('Борис', at(500));
    await say(BOT, 'Вы записаны', at(5));
    const page = (filter: ClientDialogFilter, number = 1, pageSize = 20) =>
      dialogs.search(locationId, { filter, page: number, pageSize } as never);

    const all = await page(ClientDialogFilter.ALL);
    expect(
      all.items.map((item) => [item.chat.id, item.lastMessage?.text]),
    ).toEqual([
      [waits, 'Последнее'],
      [chatId, 'Вы записаны'],
    ]);
    expect(all.totalItems).toBe(2);
    const second = await page(ClientDialogFilter.ALL, 2, 1);
    expect(second.items.map((item) => item.chat.id)).toEqual([chatId]);
    expect((await page(ClientDialogFilter.WAITING)).totalItems).toBe(1);
  });

  it('forgets old talks nobody goes on with', async () => {
    const now = new Date();
    const old = subDays(now, 400);
    const { id: gone } = await talk({
      createdAt: old,
      waitingSince: old,
      status: WAITING,
    });
    await db.clientBotChat.update({
      where: { id: chatId },
      data: { lastMessageAt: old },
    });
    chatId = await chat('Вера', subMinutes(now, 5));
    const { id: alive } = await talk({ createdAt: old });
    await store.deleteOld(now);
    expect(await store.find(gone)).toBeNull();
    expect(await store.find(alive)).not.toBeNull();
  });
});
