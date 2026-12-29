import { Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { DialogChats } from './dialog-chats.service.js';
import { ClientDialogFilter } from '../enums/client-dialog-filter.enum.js';
import {
  chat,
  conversation,
  led,
  NOON,
  SCHEDULE,
} from '../testing/fixtures.js';
import { dialogsOf } from '../rules/dialog-where.js';
import { ClientBotHistory } from '../../client-bot/services/client-bot-history.service.js';
import { ClientDialogs } from './client-dialogs.service.js';

const row = (id: string, conversations = [] as ReturnType<typeof led>[]) => ({
  ...chat(),
  id,
  location: null,
  phone: null,
  conversations,
});

function setup({ isVisible = true, waiting = 0, rest = 0 } = {}) {
  const chats = {
    count: vi.fn(async ({ where }: Prisma.ClientBotChatCountArgs) => {
      const text = JSON.stringify(where);
      if (!text.includes('waitingSince')) return isVisible ? 1 : 0;
      return isWaitingList(where) ? waiting : rest;
    }),
    findFirst: vi.fn(async () => (isVisible ? row('chat', [led()]) : null)),
    findMany: vi.fn(
      async ({
        where,
        skip = 0,
        take = 0,
      }: Prisma.ClientBotChatFindManyArgs) => {
        const [name, total] = isWaitingList(where)
          ? ['waiting', waiting]
          : ['rest', rest];
        return Array.from({ length: total }, (_, index) =>
          row(`${name}-${index + 1}`),
        ).slice(skip, skip + take);
      },
    ),
  };
  const messages = {
    findFirst: vi.fn(async (_: unknown): Promise<object | null> => ({
      id: 'oldest',
      createdAt: NOON,
      photoKey: null,
    })),
    findMany: vi.fn(async (_: unknown): Promise<object[]> => []),
  };
  const queryRaw = vi.fn(async () => [{ id: 'last' }]);
  const schedules = {
    byLocation: vi.fn(
      async (ids: string[]) => new Map(ids.map((id) => [id, SCHEDULE])),
    ),
  };
  const db = {
    clientBotChat: chats,
    clientBotMessage: messages,
    $queryRaw: queryRaw,
  };
  const clients = {
    contactsInBrand: async () => new Map(),
    contactsByPhone: async () => new Map(),
    findByName: async () => [],
  };
  const bots = {
    opened: vi.fn(async (): Promise<{ username: string } | null> => null),
  };
  const service = new ClientDialogs(
    new DialogChats(testDb(db), clients as never),
    new ClientBotHistory(testDb(db)),
    { findById: async () => ({ brandId: 'brand' }) } as never,
    schedules as never,
    clients as never,
    { of: async () => ({ phone: null, bookedAt: null }) } as never,
    { byId: async () => new Map([['maria', 'Мария']]) } as never,
    {
      url: async (key: string) => `https://files.test/${key}`,
      isOf: (botId: string, key: string) => key.startsWith(`${botId}/`),
    } as never,
    bots as never,
  );
  return { bots, chats, messages, queryRaw, schedules, service };
}

function isWaitingList(where: unknown): boolean {
  const { conversations } = (
    where as { AND: { conversations: object }[] }
  ).AND.at(-1)!;
  return 'some' in conversations;
}

const page = (number: number, filter = ClientDialogFilter.ALL) => ({
  filter,
  page: number,
  pageSize: 3,
});

describe('ClientDialogs', () => {
  it('a location sees its questions, its people and those without a location, never what is asked elsewhere', () => {
    expect(dialogsOf('brand', 'loc')).toMatchObject({
      bot: { brandId: 'brand' },
      OR: [
        { conversations: { some: { locationId: 'loc' } } },
        {
          OR: [{ locationId: 'loc' }, { locationId: null }],
          conversations: { none: { locationId: { not: 'loc' } } },
        },
      ],
    });
  });

  it('a business without an open bot has nothing to show or to count', async () => {
    const { bots, chats, service } = setup();
    expect(await service.summary('loc')).toEqual({
      botUsername: null,
      waitingCount: 0,
    });
    expect(chats.count).not.toHaveBeenCalled();
    bots.opened.mockResolvedValue({ username: 'lokon_bot' });
    expect(await service.summary('loc')).toMatchObject({
      botUsername: 'lokon_bot',
    });
  });

  it('a picture of another bot does not go to the client', () => {
    const { service } = setup();
    expect(service.photoKeyOf({ botId: 'bot' }, 'bot/1.jpg')).toBe('bot/1.jpg');
    expect(() => service.photoKeyOf({ botId: 'bot' }, 'other/1.jpg')).toThrow();
  });

  it('those who wait go first, the rest goes on from the same page', async () => {
    const { service } = setup({ waiting: 4, rest: 3 });
    const ids = async (number: number) =>
      (await service.search('loc', page(number))).items.map(
        (item) => item.chat.id,
      );
    expect(await ids(1)).toEqual(['waiting-1', 'waiting-2', 'waiting-3']);
    expect(await ids(2)).toEqual(['waiting-4', 'rest-1', 'rest-2']);
    expect(await ids(3)).toEqual(['rest-3']);
    expect(
      await service.search('loc', page(1, ClientDialogFilter.WAITING)),
    ).toMatchObject({ totalItems: 4 });
  });

  it('asks for the last messages of a page once, not for every message', async () => {
    const { service, messages, queryRaw } = setup({ rest: 3 });
    messages.findMany.mockResolvedValue([{ id: 'last', chatId: 'rest-2' }]);
    const { items } = await service.search('loc', page(1));
    expect(queryRaw).toHaveBeenCalledOnce();
    expect(messages.findMany).toHaveBeenCalledOnce();
    expect(items.map(({ lastMessage }) => lastMessage?.id ?? null)).toEqual([
      null,
      'last',
      null,
    ]);
  });

  it('tells who leads the talk', async () => {
    const { service, schedules } = setup();
    expect(await service.find('loc', 'chat', NOON)).toMatchObject({
      conversation: { staffName: 'Мария', isLed: true },
    });
    expect(schedules.byLocation).toHaveBeenCalledExactlyOnceWith([
      conversation().locationId,
    ]);
  });

  it('a chat another location sees is not found: nor its messages and photos', async () => {
    const { service, messages } = setup({ isVisible: false });
    for (const read of [
      () => service.find('loc', 'foreign'),
      () => service.messages('loc', 'foreign'),
      () => service.photoUrl('loc', 'foreign', 'photo'),
    ])
      await expect(read()).rejects.toMatchObject({
        errorCode: ErrorCode.CLIENT_DIALOG_NOT_FOUND.code,
      });
    expect(messages.findMany).not.toHaveBeenCalled();
    expect(messages.findFirst).not.toHaveBeenCalled();
  });

  it('messages go by 50 and on from the oldest shown, found in this chat only', async () => {
    const { service, messages } = setup();
    messages.findMany.mockResolvedValue(
      Array.from({ length: 51 }, (_, index) => ({ id: `m${index}` })),
    );
    const { items, hasMore } = await service.messages('loc', 'chat', 'oldest');
    expect(items).toHaveLength(50);
    expect(hasMore).toBe(true);
    expect(messages.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'oldest', chatId: 'chat' } }),
    );
    expect(JSON.stringify(messages.findMany.mock.calls[0][0])).toContain(
      JSON.stringify({ createdAt: { lt: NOON } }),
    );
  });

  it('a photo is opened by its message in this chat', async () => {
    const { service, messages } = setup();
    await expect(service.photoUrl('loc', 'chat', 'text')).rejects.toMatchObject(
      {
        errorCode: ErrorCode.CLIENT_DIALOG_NOT_FOUND.code,
      },
    );
    messages.findFirst.mockResolvedValue({ photoKey: 'key' });
    expect(await service.photoUrl('loc', 'chat', 'photo')).toBe(
      'https://files.test/key',
    );
    expect(messages.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: 'photo', chatId: 'chat' } }),
    );
  });
});
