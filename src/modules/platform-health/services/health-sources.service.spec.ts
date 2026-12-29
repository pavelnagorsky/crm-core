import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { HEALTH_TIMEOUT_MS } from '../constants/health.constants.js';
import { HealthSourcesService } from './health-sources.service.js';

describe('HealthSourcesService', () => {
  afterEach(() => vi.useRealTimers());

  it('gives up on every source that hangs', async () => {
    vi.useFakeTimers();
    const hang = () => new Promise<never>(() => undefined);
    const service = new HealthSourcesService(
      testDb({ $queryRaw: hang }),
      { ping: hang } as never,
      { ready: true } as never,
      { healthSnapshot: hang } as never,
      { lastOnlineBookingAt: hang } as never,
      { snapshot: hang } as never,
      { healthSnapshot: hang } as never,
      { enabled: true } as never,
      { today: hang } as never,
      { healthSnapshot: hang } as never,
    );

    const collected = service.collect(new Date());
    await vi.advanceTimersByTimeAsync(HEALTH_TIMEOUT_MS);

    await expect(collected).resolves.toEqual({
      database: false,
      aiEnabled: true,
    });
  });
});
