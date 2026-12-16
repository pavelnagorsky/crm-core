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

/**
 * An address part from a name: Cyrillic in Latin letters, anything else a hyphen, at most
 * `maxLength` characters without hyphens at the ends. The SQL backfill of location addresses
 * (migration 20261215130100_booking_network) repeats this table.
 */
export function slugifyName(value: string, maxLength: number): string {
  const latin = [...value.trim().toLowerCase()]
    .map((char) => CYRILLIC_TO_LATIN[char] ?? char)
    .join('');
  return trimSlug(latin.replace(/[^a-z0-9]+/g, '-'), maxLength);
}

/** The first `maxLength` characters without hyphens at the ends. */
export function trimSlug(value: string, maxLength: number): string {
  return value.slice(0, maxLength).replace(/^-+|-+$/g, '');
}
