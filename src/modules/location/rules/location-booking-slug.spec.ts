import {
  fallbackLocationBookingSlug,
  isReservedLocationBookingSlug,
  locationBookingSlugBase,
  locationBookingSlugCandidates,
  pickLocationBookingSlug,
} from './location-booking-slug.js';

describe('location booking slug', () => {
  it.each([
    ['Филиал', 'filial'],
    ['ЦЕНТРАЛЬНЫЙ Щука', 'tsentralnyy-schuka'],
    ['Минск, пр-т Независимости 4', 'minsk-pr-t-nezavisimosti-4'],
    ['', 'filial'],
    ['   ', 'filial'],
    ['!!!', 'filial'],
    ['icon', 'icon'],
    ['a'.repeat(60), 'a'.repeat(44)],
    [`${'a'.repeat(43)} b`, 'a'.repeat(43)],
  ])('base of %j is %j', (name, base) => {
    expect(locationBookingSlugBase(name)).toBe(base);
  });

  it('lists base, base-2 ... base-30', () => {
    const candidates = locationBookingSlugCandidates('Филиал');
    expect(candidates).toHaveLength(30);
    expect(candidates.slice(0, 3)).toEqual(['filial', 'filial-2', 'filial-3']);
    expect(candidates.at(-1)).toBe('filial-30');
  });

  it('drops a reserved name and keeps its suffixed forms', () => {
    const candidates = locationBookingSlugCandidates('Icon');
    expect(candidates).not.toContain('icon');
    expect(candidates[0]).toBe('icon-2');
    expect(isReservedLocationBookingSlug('sitemap')).toBe(true);
    expect(locationBookingSlugCandidates('My')[0]).toBe('my-2');
    expect(isReservedLocationBookingSlug('icon-2')).toBe(false);
  });

  it('walks the brand in order like the SQL backfill', () => {
    const taken = new Set<string>();
    const names = ['Филиал', 'Филиал', 'Филиал 2', 'Филиал'];
    const result = names.map((name) => {
      const slug = pickLocationBookingSlug(name, taken, () => 'abcdef');
      taken.add(slug);
      return slug;
    });
    // "Филиал 2" has base filial-2, taken by the second branch: it goes on to filial-2-2.
    expect(result).toEqual(['filial', 'filial-2', 'filial-2-2', 'filial-3']);
  });

  it('falls back to the base and random part when all 30 are taken', () => {
    const taken = new Set(locationBookingSlugCandidates('Филиал'));
    expect(pickLocationBookingSlug('Филиал', taken, () => 'a1b2c3')).toBe(
      'filial-a1b2c3',
    );
  });

  it('keeps the fallback within 48 characters', () => {
    const name = 'a'.repeat(60);
    const taken = new Set(locationBookingSlugCandidates(name));
    const slug = pickLocationBookingSlug(name, taken, () => 'a1b2c3');
    expect(slug).toBe(`${'a'.repeat(41)}-a1b2c3`);
    expect(slug.length).toBeLessThanOrEqual(48);
  });

  it('trims a hyphen left by the cut before the random part', () => {
    expect(fallbackLocationBookingSlug(`${'a'.repeat(40)}-b`, 'a1b2c3')).toBe(
      `${'a'.repeat(40)}-a1b2c3`,
    );
  });
});
