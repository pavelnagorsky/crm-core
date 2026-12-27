import { createTestCache } from '../../../shared/cache/testing/create-test-cache.js';
import { AnalyticsTab } from '../enums/analytics-tab.enum.js';
import { AnalyticsSnapshot } from '../interfaces/analytics-snapshot.interface.js';
import { AnalyticsSnapshotsService } from './analytics-snapshots.service.js';

describe('AnalyticsSnapshotsService', () => {
  const evening = new Date('2026-12-27T20:55:00Z');
  const midnight = new Date('2026-12-27T21:00:00Z');
  const count = vi.fn(() =>
    Promise.resolve({
      computedAt: evening,
      lists: { WORKING: ['a'] },
    } as unknown as AnalyticsSnapshot),
  );

  it('counts a tab once for a period and a day of Minsk', async () => {
    const snapshots = new AnalyticsSnapshotsService(createTestCache());
    const get = (tab: AnalyticsTab, part: string, now: Date) =>
      snapshots.get(tab, [part], now, count);

    await get(AnalyticsTab.GROWTH, '30d', evening);
    const again = await get(AnalyticsTab.GROWTH, '30d', evening);
    expect(count).toHaveBeenCalledTimes(1);
    expect(again).toEqual({ computedAt: evening, lists: { WORKING: ['a'] } });

    await get(AnalyticsTab.GROWTH, '90d', evening);
    await get(AnalyticsTab.MONEY, '30d', evening);
    await get(AnalyticsTab.GROWTH, '30d', midnight);
    expect(count).toHaveBeenCalledTimes(4);
  });
});
