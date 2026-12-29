import { describe, expect, it, vi } from 'vitest';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { ClientBotCheckStatus } from '../enums/client-bot-check-status.enum.js';
import { ClientBotWorkStatus } from '../enums/client-bot-work-status.enum.js';
import { ClientBotSetupService } from './client-bot-setup.service.js';

function setUp(checked: ClientBotCheckStatus, checkedAt: Date | null = null) {
  const health = { markBroken: vi.fn(), markWorking: vi.fn() };
  const service = new ClientBotSetupService(
    testDb({
      clientBot: {
        findUnique: async () => ({ id: 'bot', status: 'ACTIVE', checkedAt }),
      },
    }),
    {} as never,
    { of: async () => ({}) } as never,
    { of: () => ({ id: 'bot' }) } as never,
    health as never,
    {
      setup: async () => ClientBotWorkStatus.RETRY,
      check: async () => new Map([['bot', checked]]),
    } as never,
    { enabled: false } as never,
    {} as never,
  );
  const work = (retryCount: number) =>
    service.work({
      data: { botId: 'bot', task: 'setup' },
      retryCount,
      retryLimit: 5,
    });
  return { health, work };
}

describe('ClientBotSetupService', () => {
  it('tries again while Telegram is busy', async () => {
    const { health, work } = setUp(ClientBotCheckStatus.OK);
    await expect(work(1)).rejects.toThrow('busy');
    expect(health.markBroken).not.toHaveBeenCalled();
  });

  it('an unfinished look does not break a bot that answers', async () => {
    const { health, work } = setUp(ClientBotCheckStatus.OK);
    await work(5);
    expect(health.markWorking).toHaveBeenCalledWith(['bot']);
    expect(health.markBroken).not.toHaveBeenCalled();
  });

  it('a silent Telegram does not break a bot that has worked', async () => {
    const { health, work } = setUp(ClientBotCheckStatus.UNKNOWN, new Date());
    await work(5);
    expect(health.markBroken).not.toHaveBeenCalled();
    expect(health.markWorking).not.toHaveBeenCalled();
  });

  it('a refused token breaks also a bot that has worked', async () => {
    const { health, work } = setUp(
      ClientBotCheckStatus.UNAUTHORIZED,
      new Date(),
    );
    await work(5);
    expect(health.markBroken).toHaveBeenCalledWith('bot', 'setup');
  });

  it('a new bot nobody could set up is broken', async () => {
    const { health, work } = setUp(ClientBotCheckStatus.UNKNOWN);
    await work(5);
    expect(health.markBroken).toHaveBeenCalledWith('bot', 'setup');
  });
});
