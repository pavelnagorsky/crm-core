import { slugifyName, trimSlug } from '../../../shared/i18n/transliterate.js';
import { classifySlug } from './booking-page-slug.js';

const SLUG_MAX_LENGTH = 48;
const NUMBERED_CANDIDATES = 30;
const FALLBACK_SLUG = 'salon';

/**
 * Addresses to try for the draft page of a new location, in order: the brand, the brand with
 * the location, then the brand with a number (docs/onboarding-plan.md, edge case 8).
 */
export function draftSlugCandidates(
  brandName: string,
  locationName: string,
): string[] {
  const brand = slugifyName(brandName, SLUG_MAX_LENGTH) || FALLBACK_SLUG;
  const location = slugifyName(locationName, SLUG_MAX_LENGTH);
  const candidates = [brand];
  if (location && location !== brand)
    candidates.push(trimSlug(`${brand}-${location}`, SLUG_MAX_LENGTH));
  for (let number = 2; number < 2 + NUMBERED_CANDIDATES; number++) {
    const suffix = `-${number}`;
    candidates.push(
      `${trimSlug(brand, SLUG_MAX_LENGTH - suffix.length)}${suffix}`,
    );
  }
  return [...new Set(candidates)].filter((slug) => classifySlug(slug) === 'OK');
}
