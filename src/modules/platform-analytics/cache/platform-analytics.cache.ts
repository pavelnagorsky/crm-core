import { defineCache } from '../../../shared/cache/define-cache.js';
import { CacheNamespace } from '../../../shared/cache/enums/cache-namespace.enum.js';
import { AnalyticsCacheKey } from '../interfaces/analytics-cache-key.interface.js';
import { AnalyticsSnapshot } from '../interfaces/analytics-snapshot.interface.js';

/** Nothing invalidates it: the numbers may be ten minutes old. */
export const PLATFORM_ANALYTICS_CACHE = defineCache<
  AnalyticsCacheKey,
  AnalyticsSnapshot
>({
  namespace: CacheNamespace.PLATFORM_ANALYTICS,
  identity: ({ tab, day, parts }) => [tab, day, ...parts],
  dependencies: () => [],
  policy: { ttlMs: 10 * 60_000, refreshAheadMs: 0 },
});
