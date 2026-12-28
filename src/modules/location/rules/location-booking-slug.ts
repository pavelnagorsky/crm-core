import { slugifyName, trimSlug } from '../../../shared/i18n/transliterate.js';

/** Names the site serves itself under a branch address: a branch must not take them. */
export const LOCATION_BOOKING_SLUG_RESERVED: readonly string[] = [
  'opengraph-image',
  'twitter-image',
  'icon',
  'apple-icon',
  'sitemap',
  'manifest',
  // «Мои записи» of a client (docs/guest-page-api.md).
  'my',
];

export const LOCATION_BOOKING_SLUG_BASE_LENGTH = 44;
/** Candidates of a name: the base and the base with -2 ... -30. */
export const LOCATION_BOOKING_SLUG_MAX_SUFFIX = 30;
const FALLBACK_BASE_LENGTH = 41;
const EMPTY_NAME_BASE = 'filial';

export function isReservedLocationBookingSlug(slug: string): boolean {
  return LOCATION_BOOKING_SLUG_RESERVED.includes(slug);
}

/** The name in Latin letters, at most 44 characters; `filial` for a name with no letters or digits. */
export function locationBookingSlugBase(name: string): string {
  return (
    slugifyName(name, LOCATION_BOOKING_SLUG_BASE_LENGTH) || EMPTY_NAME_BASE
  );
}

/**
 * The addresses to try for a new branch, in order: `base`, `base-2` ... `base-30`, reserved names
 * left out. The SQL backfill of migration 20261215130100_booking_network follows the same rule.
 */
export function locationBookingSlugCandidates(name: string): string[] {
  const base = locationBookingSlugBase(name);
  const candidates = [base];
  for (let suffix = 2; suffix <= LOCATION_BOOKING_SLUG_MAX_SUFFIX; suffix++)
    candidates.push(`${base}-${suffix}`);
  return candidates.filter((slug) => !isReservedLocationBookingSlug(slug));
}

/** When every candidate is taken: the base cut to 41 characters and 6 random hex characters. */
export function fallbackLocationBookingSlug(
  base: string,
  randomPart: string,
): string {
  return `${trimSlug(base, FALLBACK_BASE_LENGTH)}-${randomPart}`;
}

/** The first candidate that is not in `taken`, else the fallback. */
export function pickLocationBookingSlug(
  name: string,
  taken: ReadonlySet<string>,
  randomPart: () => string,
): string {
  const free = locationBookingSlugCandidates(name).find(
    (slug) => !taken.has(slug),
  );
  return (
    free ??
    fallbackLocationBookingSlug(locationBookingSlugBase(name), randomPart())
  );
}
