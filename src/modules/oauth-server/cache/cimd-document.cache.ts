import { defineCache } from '../../../shared/cache/define-cache.js';
import { CacheNamespace } from '../../../shared/cache/enums/cache-namespace.enum.js';
import { CIMD_MAX_CACHE_MS } from '../constants/oauth.constants.js';
import { CimdDocument } from '../interfaces/cimd-document.interface.js';

/** A checked metadata document, usable until the time its cache headers allow (at most a day). */
export const CIMD_DOCUMENT_CACHE = defineCache<{ url: string }, CimdDocument>({
  namespace: CacheNamespace.CIMD_DOCUMENT,
  identity: ({ url }) => [url],
  dependencies: () => [],
  policy: { ttlMs: CIMD_MAX_CACHE_MS, refreshAheadMs: 0 },
  isUsable: (value) => value.expiresAt > Date.now(),
});
