import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AdvisoryLock } from '../../../shared/database/transactions/advisory-lock.js';
import { FAREWELL_BATCH } from '../constants/client-bot.constants.js';
import { ClientBots } from './client-bots.service.js';

describe('ClientBots.activate', () => {
  const db = {
    clientBot: { findMany: vi.fn(), update: vi.fn() },
    clientBotChat: { findMany: vi.fn() },
    $transaction: vi.fn(),
  };
  const messages = { queueMany: vi.fn() };
  const setup = { send: vi.fn() };
  const publisher = { publish: vi.fn() };
  const missing = vi.fn();
  const none = {} as never;
  const bots = new ClientBots(
    testDb(db),
    none,
    { openings: { missing } } as never,
    none,
    none,
    none,
    messages as never,
    setup as never,
    none,
    none,
    none,
    publisher as never,
  );
  const bot = (id: string, status: string, over: object = {}) => ({
    id,
    status,
    brandId: 'brand',
    username: id,
    stoppedAt: null,
    brokenAt: null,
    activatedAt: null,
    ...over,
  });
  const activate = () => bots.activate('brand', { name: 'Ольга' } as never);
  const stoppedAt = new Date();

  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(AdvisoryLock, 'xact').mockResolvedValue(undefined);
    db.$transaction.mockImplementation((act: (tx: object) => unknown) =>
      act(db),
    );
    missing.mockResolvedValue([]);
    db.clientBotChat.findMany.mockResolvedValue([]);
  });

  it('opens the tested bot and replaces the working one', async () => {
    db.clientBot.findMany.mockResolvedValue([
      bot('old', 'ACTIVE'),
      bot('new', 'TESTING'),
    ]);
    await activate();
    expect(
      db.clientBot.update.mock.calls.map(([{ where, data }]) => [
        where.id,
        data.status,
      ]),
    ).toEqual([
      ['old', 'REPLACED'],
      ['new', 'ACTIVE'],
    ]);
  });

  it.each([
    [
      'the tested bot',
      [bot('old', 'ACTIVE'), bot('new', 'TESTING', { stoppedAt })],
    ],
    [
      'the working bot',
      [bot('old', 'ACTIVE', { stoppedAt }), bot('new', 'TESTING')],
    ],
    ['the paused bot', [bot('old', 'PAUSED', { stoppedAt })]],
  ])('changes nothing when Klendo has stopped %s', async (_, rows) => {
    db.clientBot.findMany.mockResolvedValue(rows);
    await expect(activate()).rejects.toMatchObject({
      errorCode: 'CLIENT_BOT_STOPPED',
    });
    expect(db.clientBot.update).not.toHaveBeenCalled();
  });

  it('writes the last words in parts, one pace for all of them', async () => {
    db.clientBot.findMany.mockResolvedValue([
      bot('old', 'ACTIVE'),
      bot('new', 'TESTING'),
    ]);
    db.clientBotChat.findMany.mockResolvedValue(
      Array.from({ length: FAREWELL_BATCH + 1 }, (_, id) => ({ id: `${id}` })),
    );
    await activate();
    const [first, second] = messages.queueMany.mock.calls.map(
      ([drafts]) => drafts,
    );
    expect(first).toHaveLength(FAREWELL_BATCH);
    expect(second).toHaveLength(1);
    expect(second[0].sendAt.getTime()).toBeGreaterThan(
      first[0].sendAt.getTime(),
    );
  });
});
