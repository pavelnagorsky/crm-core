import { Logger } from '@nestjs/common';
import { TelegramCleanupCron } from './telegram-cleanup.cron.js';

describe('TelegramCleanupCron', () => {
  afterEach(() => vi.restoreAllMocks());

  it('removes old tokens and cards and says so only when there were any', async () => {
    const log = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const cron = new TelegramCleanupCron(
      { deleteExpiredTokens: vi.fn().mockResolvedValue(3) } as never,
      { deleteOld: vi.fn().mockResolvedValue(0) } as never,
      { run: vi.fn().mockResolvedValue(0) } as never,
    );
    await cron.deleteTokens();
    await cron.deleteCards();
    await cron.sweepAccess();
    expect(log).toHaveBeenCalledExactlyOnceWith(
      'old telegram links removed: count=3',
    );
  });
});
