import { Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { SAID } from '../rules/said.js';
import { ClientBotHistory } from './client-bot-history.service.js';

const NOON = new Date('2026-12-30T09:00:00Z');

function setup() {
  const messages = {
    findFirst: vi.fn(async (_: unknown): Promise<object | null> => null),
    findMany: vi.fn(async (_: unknown): Promise<object[]> => []),
  };
  const queryRaw = vi.fn(
    async (_text: TemplateStringsArray, ..._values: unknown[]) => [
      { id: 'last' },
    ],
  );
  const history = new ClientBotHistory(
    testDb({
      clientBotMessage: messages,
      $queryRaw: queryRaw,
    }),
  );
  return { history, messages, queryRaw };
}

describe('ClientBotHistory', () => {
  it('a page has only what was said, on from the oldest shown', async () => {
    const { history, messages } = setup();
    messages.findFirst.mockResolvedValue({ id: 'oldest', createdAt: NOON });
    await history.page('chat', 'oldest', 51);
    expect(messages.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'oldest', chatId: 'chat' } }),
    );
    expect(messages.findMany).toHaveBeenCalledWith({
      where: {
        AND: [
          { chatId: 'chat' },
          SAID,
          {
            OR: [
              { createdAt: { lt: NOON } },
              { createdAt: NOON, id: { lt: 'oldest' } },
            ],
          },
        ],
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: 51,
    });
  });

  it('the last messages follow the same rule in one query', async () => {
    const { history, messages, queryRaw } = setup();
    const message = { id: 'last', chatId: 'b' };
    messages.findMany.mockResolvedValue([message]);
    expect(await history.lastByChat(['a', 'b'], ['a'])).toEqual(
      new Map([['b', message]]),
    );
    const [text, ...values] = queryRaw.mock.calls[0];
    const query = Prisma.sql(text, ...(values as Prisma.Sql[]));
    expect(query.sql).toContain(
      `("author" <> 'BOT' OR "telegramMessageId" IS NOT NULL)`,
    );
    expect(query.values).toEqual([['a', 'b'], ['a']]);
  });

  it('asks nothing for no chats', async () => {
    const { history, queryRaw } = setup();
    expect(await history.lastByChat([], [])).toEqual(new Map());
    expect(queryRaw).not.toHaveBeenCalled();
  });

  it('a photo is found in its own chat only', async () => {
    const { history, messages } = setup();
    expect(await history.photoKey('chat', 'foreign')).toBeNull();
    messages.findFirst.mockResolvedValue({ photoKey: 'key' });
    expect(await history.photoKey('chat', 'photo')).toBe('key');
    expect(messages.findFirst).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: 'photo', chatId: 'chat' } }),
    );
  });
});
