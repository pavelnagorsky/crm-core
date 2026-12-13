import { Location } from '@prisma/client';
import { BrandBonusLocale } from '../interfaces/brand-bonus-locale.interface.js';

/** A brand without active locations has no purchases: its program counts in UTC and has no currency. */
const NO_LOCATIONS: BrandBonusLocale = {
  timezone: 'UTC',
  currency: '',
  currencyMixed: false,
  locationIds: [],
};

/**
 * The locale of a bonus program from the active locations of its brand, oldest first: the zone of
 * the oldest one (as the billing origin), their currency.
 */
export function brandBonusLocale(
  locations: readonly Pick<Location, 'id' | 'timezone' | 'currency'>[],
): BrandBonusLocale {
  const [oldest] = locations;
  if (!oldest) return NO_LOCATIONS;
  return {
    timezone: oldest.timezone,
    currency: oldest.currency,
    currencyMixed: new Set(locations.map((location) => location.currency)).size > 1,
    locationIds: locations.map((location) => location.id),
  };
}
