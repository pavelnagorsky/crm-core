import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { activeTransaction } from '../../../shared/database/transactions/transaction-context.js';
import { ManagedTokenStatus } from '../enums/managed-token-status.enum.js';
import { ClientBotTroubled } from '../events/client-bot.events.js';
import { ClientBotHealth } from './client-bot-health.service.js';

const { OK, GONE, RETRY } = ManagedTokenStatus;

describe('ClientBotHealth', () => {
  const bot = { id: 'bot', telegramBotId: 1n, tokenCipher: 'sealed:old' };
  const clientBot = {
    update: vi.fn(),
    updateMany: vi.fn(),
    findUniqueOrThrow: vi.fn(),
  };
  const db = {
    clientBot,
    $transaction: (act: (tx: object) => unknown) => act({ clientBot }),
  };
  const managed = { current: vi.fn() };
  const setup = { send: vi.fn() };
  const publisher = { publish: vi.fn() };
  const health = new ClientBotHealth(
    testDb(db),
    {
      open: () => 'old',
      seal: (token: string) => `sealed:${token}`,
    } as never,
    managed as never,
    setup as never,
    publisher as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    clientBot.updateMany.mockResolvedValue({ count: 1 });
    clientBot.findUniqueOrThrow.mockResolvedValue({ brandId: 'brand' });
  });

  it('saves a new token and puts the webhook back', async () => {
    managed.current.mockResolvedValue({ status: OK, token: 'new' });
    expect(await health.renewToken(bot)).toBe(true);
    expect(clientBot.update).toHaveBeenCalledWith({
      where: { id: 'bot' },
      data: { tokenCipher: 'sealed:new', brokenAt: null, errorCode: null },
    });
    expect(setup.send).toHaveBeenCalledWith({ botId: 'bot', task: 'setup' });
    expect(publisher.publish).not.toHaveBeenCalled();
  });

  it('asks for the webhook in the transaction of the caller', async () => {
    const tx = { clientBot: { update: vi.fn() } };
    let sentIn: unknown;
    setup.send.mockImplementation(async () => {
      sentIn = activeTransaction()?.client;
    });
    await inTransaction(tx, () => health.saveToken('bot', 'new', {}));
    expect(tx.clientBot.update).toHaveBeenCalledOnce();
    expect(clientBot.update).not.toHaveBeenCalled();
    expect(setup.send).toHaveBeenCalledWith({ botId: 'bot', task: 'setup' });
    expect(sentIn).toBe(tx);
  });

  it.each([
    ['the bot is deleted', { status: GONE }],
    ['Telegram refuses the current token', { status: OK, token: 'old' }],
  ])('is broken when %s', async (_, answer) => {
    managed.current.mockResolvedValue(answer);
    expect(await health.renewToken(bot)).toBe(false);
    expect(publisher.publish).toHaveBeenCalledExactlyOnceWith(
      ClientBotTroubled,
      expect.objectContaining({
        brandId: 'brand',
        data: { botId: 'bot', trouble: 'BROKEN' },
      }),
    );
    expect(setup.send).not.toHaveBeenCalled();
  });

  it('decides nothing while nobody knows the token', async () => {
    managed.current.mockResolvedValue({ status: RETRY });
    await expect(health.renewToken(bot)).rejects.toThrow();
    expect(clientBot.updateMany).not.toHaveBeenCalled();
  });

  it('tells the owner of a broken bot once', async () => {
    clientBot.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 0 });
    await health.markBroken('bot', 'gone');
    await health.markBroken('bot', 'gone');
    expect(publisher.publish).toHaveBeenCalledOnce();
  });
});
