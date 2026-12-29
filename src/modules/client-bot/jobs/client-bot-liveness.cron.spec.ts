import { subDays } from 'date-fns';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { CHECK_BATCH } from '../constants/client-bot.constants.js';
import { ClientBotCheckStatus } from '../enums/client-bot-check-status.enum.js';
import { ClientBotTroubled } from '../events/client-bot.events.js';
import { ClientBotLivenessCron } from './client-bot-liveness.cron.js';

describe('ClientBotLivenessCron', () => {
  const bot = (id: string, over: object = {}) => ({
    id,
    brandId: 'brand',
    ownerUserId: 'owner',
    ownerLostAt: null,
    ...over,
  });
  const clientBot = {
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
  };
  const db = {
    clientBot,
    $transaction: (act: (tx: object) => unknown) => act({ clientBot }),
  };
  const bots = { retireLost: vi.fn() };
  const health = { markWorking: vi.fn(), renewToken: vi.fn() };
  const telegram = { check: vi.fn() };
  const access = { findOwnerIdsByBrands: vi.fn() };
  const publisher = { publish: vi.fn() };
  const cron = new ClientBotLivenessCron(
    testDb(db),
    { enabled: true } as never,
    bots as never,
    { of: ({ id }: { id: string }) => ({ id }) } as never,
    health as never,
    telegram as never,
    access as never,
    publisher as never,
  );

  beforeEach(() => {
    vi.resetAllMocks();
    telegram.check.mockResolvedValue(new Map());
    access.findOwnerIdsByBrands.mockResolvedValue(
      new Map([['brand', ['owner']]]),
    );
    clientBot.updateMany.mockResolvedValue({ count: 1 });
  });

  it('notes the working bots and takes new tokens for the refused ones', async () => {
    const refused = bot('refused');
    clientBot.findMany.mockResolvedValue([bot('ok'), refused, bot('silent')]);
    telegram.check.mockResolvedValue(
      new Map([
        ['ok', ClientBotCheckStatus.OK],
        ['refused', ClientBotCheckStatus.UNAUTHORIZED],
        ['silent', ClientBotCheckStatus.UNKNOWN],
      ]),
    );
    await cron.run();
    expect(health.markWorking).toHaveBeenCalledWith(['ok']);
    expect(health.renewToken.mock.calls).toEqual([[refused]]);
  });

  it('goes on after a failed call', async () => {
    clientBot.findMany.mockResolvedValue([
      ...Array.from({ length: CHECK_BATCH }, (_, i) => bot(`${i}`)),
      bot('last', { ownerUserId: null }),
    ]);
    telegram.check
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValue(new Map([['last', ClientBotCheckStatus.OK]]));
    await cron.run();
    expect(health.markWorking).toHaveBeenCalledWith(['last']);
    expect(publisher.publish).toHaveBeenCalledOnce();
  });

  const days = (count: number) => subDays(new Date(), count);
  it.each([
    // creator, lost since, told now, forgiven, retired
    ['an owner', 'owner', null, 0, 0, 0],
    ['an owner again', 'owner', days(20), 0, 1, 0],
    ['not an owner any more', 'other', null, 1, 0, 0],
    ['deleted', null, null, 1, 0, 0],
    ['lost for 13 days', 'other', days(13), 0, 0, 0],
    ['lost for 15 days', 'other', days(15), 0, 0, 1],
  ])(
    'the creator is %s',
    async (_, ownerUserId, ownerLostAt, told, forgiven, retired) => {
      clientBot.findMany.mockResolvedValue([
        bot('bot', { ownerUserId, ownerLostAt }),
      ]);
      await cron.run();
      expect(publisher.publish).toHaveBeenCalledTimes(told);
      if (told)
        expect(publisher.publish).toHaveBeenCalledWith(
          ClientBotTroubled,
          expect.objectContaining({
            brandId: 'brand',
            data: { botId: 'bot', trouble: 'OWNER_LOST' },
          }),
        );
      expect(clientBot.update).toHaveBeenCalledTimes(forgiven);
      if (forgiven)
        expect(clientBot.update).toHaveBeenCalledWith({
          where: { id: 'bot' },
          data: { ownerLostAt: null },
        });
      expect(bots.retireLost).toHaveBeenCalledTimes(retired);
    },
  );

  it('tells about a lost owner once when two runs meet', async () => {
    clientBot.findMany.mockResolvedValue([bot('bot', { ownerUserId: null })]);
    clientBot.updateMany.mockResolvedValue({ count: 0 });
    await cron.run();
    expect(publisher.publish).not.toHaveBeenCalled();
  });
});
