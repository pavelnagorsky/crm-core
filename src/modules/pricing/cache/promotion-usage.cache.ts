import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { defineCache } from '../../../shared/cache/define-cache.js';
import { CacheNamespace } from '../../../shared/cache/enums/cache-namespace.enum.js';
import { PromotionUsage } from '../engine/interfaces/promotion-usage.interface.js';
import { PromotionUsageKey } from '../interfaces/promotion-usage-key.interface.js';

/**
 * Uses of the limited promotions as a PREVIEW pricing session shows them: at most 30 seconds
 * old, never invalidated by bookings and sales. A STORE session counts them in its transaction,
 * so a promotion shown as available is checked again when the price is written.
 */
export const PROMOTION_USAGE_CACHE = defineCache<
  PromotionUsageKey,
  Record<string, PromotionUsage>
>({
  namespace: CacheNamespace.PROMOTION_USAGE,
  identity: (key) => [
    key.locationId,
    key.ruleIds.join(','),
    key.clientId ?? '',
    key.atMs === null ? '' : String(key.atMs),
    key.bookingId ?? '',
    key.orderId ?? '',
  ],
  dependencies: ({ locationId }) => [CacheDependency.pricing(locationId)],
  policy: { ttlMs: 30_000, refreshAheadMs: 0 },
});
