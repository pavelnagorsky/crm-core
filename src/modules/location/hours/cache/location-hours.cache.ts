import { CacheDependency } from '../../../../shared/cache/cache-dependency.js';
import { SETTINGS_CACHE_POLICY } from '../../../../shared/cache/cache-policies.js';
import { defineCache } from '../../../../shared/cache/define-cache.js';
import { CacheNamespace } from '../../../../shared/cache/enums/cache-namespace.enum.js';
import { LocationHours } from '../interfaces/location-hours.interface.js';

/** The week and all special hours of a location: slots, the calendar and the public page read them. */
export const LOCATION_HOURS_CACHE = defineCache<
  { locationId: string },
  LocationHours
>({
  namespace: CacheNamespace.LOCATION_HOURS,
  identity: ({ locationId }) => [locationId],
  dependencies: ({ locationId }) => [
    CacheDependency.locationLifecycle(locationId),
    CacheDependency.locationHours(locationId),
  ],
  policy: SETTINGS_CACHE_POLICY,
});
