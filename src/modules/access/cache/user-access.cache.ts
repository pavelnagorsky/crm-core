import { CacheDependency } from '../../../shared/cache/cache-dependency.js';
import { ACCESS_CACHE_POLICY } from '../../../shared/cache/cache-policies.js';
import { defineCache } from '../../../shared/cache/define-cache.js';
import { CacheNamespace } from '../../../shared/cache/enums/cache-namespace.enum.js';
import { PERMISSIONS_VERSION } from '../constants/permissions-version.js';
import { UserAccess } from '../interfaces/user-access.interface.js';

/**
 * Access of one user; `null` when the user does not exist. Invalidated by the user (session revocation, own brand
 * created, membership changed) and by every brand and location the access covers (brand access change, new location,
 * brand or location deleted).
 */
export const USER_ACCESS_CACHE = defineCache<
  { userId: string },
  UserAccess | null
>({
  namespace: CacheNamespace.USER_ACCESS,
  identity: ({ userId }) => [userId, String(PERMISSIONS_VERSION)],
  dependencies: ({ userId }, value) => {
    const brandIds = new Set([
      ...(value?.brandMemberships ?? []).map((row) => row.brandId),
      ...(value?.locationMemberships ?? []).map((row) => row.brandId),
    ]);
    const locationIds = new Set(
      (value?.locationMemberships ?? []).map((row) => row.locationId),
    );
    return [
      CacheDependency.userAccess(userId),
      ...[...brandIds].flatMap((brandId) => [
        CacheDependency.brandAccess(brandId),
        CacheDependency.brandLifecycle(brandId),
      ]),
      ...[...locationIds].map((locationId) =>
        CacheDependency.locationLifecycle(locationId),
      ),
    ];
  },
  policy: ACCESS_CACHE_POLICY,
});
