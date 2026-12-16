import type { Location } from '@prisma/client';

export type GeocodeSource = Pick<
  Location,
  'countryCode' | 'city' | 'addressLine'
>;

const countryNames = new Intl.DisplayNames(['ru'], { type: 'region' });

/**
 * The text the geocoder gets: «{country}, {city}, {address}», empty parts left out. Null when the
 * location has no street address: nothing to look up.
 */
export function locationGeocodeQuery(location: GeocodeSource): string | null {
  const addressLine = location.addressLine?.trim();
  if (!addressLine) return null;
  const parts = [
    countryNames.of(location.countryCode),
    location.city?.trim(),
    addressLine,
  ];
  return parts.filter((part): part is string => !!part).join(', ');
}

/** The location has an address whose coordinates were not looked up yet, or were for another text. */
export function locationCoordinatesPending(
  location: GeocodeSource & Pick<Location, 'geocodedQuery'>,
): boolean {
  const query = locationGeocodeQuery(location);
  return query !== null && location.geocodedQuery !== query;
}
