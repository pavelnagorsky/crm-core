import { defineCache } from '../../../shared/cache/define-cache.js';
import { CacheNamespace } from '../../../shared/cache/enums/cache-namespace.enum.js';
import { HealthHistory } from '../interfaces/health-history.interface.js';
import { HealthReport } from '../interfaces/health-report.interface.js';

/** Nothing invalidates it: the page may be half a minute old. */
const POLICY = { ttlMs: 30_000, refreshAheadMs: 0 };

export const HEALTH_CACHE = defineCache<null, HealthReport>({
  namespace: CacheNamespace.PLATFORM_HEALTH,
  identity: () => ['report'],
  dependencies: () => [],
  policy: POLICY,
});

export const HEALTH_HISTORY_CACHE = defineCache<number, HealthHistory>({
  namespace: CacheNamespace.PLATFORM_HEALTH,
  identity: (days) => ['history', String(days)],
  dependencies: () => [],
  policy: POLICY,
});
