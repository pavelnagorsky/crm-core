import { classifySlug } from './booking-page-slug.js';

const SLUG_MAX_LENGTH = 48;
const NUMBERED_CANDIDATES = 30;
const FALLBACK_SLUG = 'salon';

const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  і: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ў: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
};

/** A booking page address from a name: Cyrillic in Latin letters, anything else a hyphen. */
export function slugifyName(value: string): string {
  const latin = [...value.trim().toLowerCase()]
    .map((char) => CYRILLIC_TO_LATIN[char] ?? char)
    .join('');
  return trimSlug(latin.replace(/[^a-z0-9]+/g, '-'));
}

/**
 * Addresses to try for the draft page of a new location, in order: the brand, the brand with
 * the location, then the brand with a number (docs/onboarding-plan.md, edge case 8).
 */
export function draftSlugCandidates(
  brandName: string,
  locationName: string,
): string[] {
  const brand = slugifyName(brandName) || FALLBACK_SLUG;
  const location = slugifyName(locationName);
  const candidates = [brand];
  if (location && location !== brand)
    candidates.push(trimSlug(`${brand}-${location}`));
  for (let number = 2; number < 2 + NUMBERED_CANDIDATES; number++) {
    const suffix = `-${number}`;
    candidates.push(
      `${trimSlug(brand.slice(0, SLUG_MAX_LENGTH - suffix.length))}${suffix}`,
    );
  }
  return [...new Set(candidates)].filter((slug) => classifySlug(slug) === 'OK');
}

function trimSlug(value: string): string {
  return value.slice(0, SLUG_MAX_LENGTH).replace(/^-+|-+$/g, '');
}
