import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { defineCache } from '../../../shared/cache/define-cache.js';
import { CacheNamespace } from '../../../shared/cache/enums/cache-namespace.enum.js';
import { ActiveConnection } from '../interfaces/active-connection.interface.js';

/**
 * A connection as MCP calls read it, `null` when it does not exist. Invalidated by `ai.connection:<id>` on revoke and
 * on a `lastUsedAt` write; the TTL bounds the staleness of the person's name.
 */
export const AI_CONNECTION_CACHE = defineCache<
  { id: string },
  ActiveConnection | null
>({
  namespace: CacheNamespace.AI_CONNECTION,
  identity: ({ id }) => [id],
  dependencies: ({ id }) => [CacheDependency.aiConnection(id)],
  policy: { ttlMs: 60 * 60_000, refreshAheadMs: 10 * 60_000 },
});
