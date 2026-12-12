import { draftSlugCandidates, slugifyName } from './booking-page-draft-slug.js';

describe('slugifyName', () => {
  it('writes Cyrillic in Latin letters and joins words with hyphens', () => {
    expect(slugifyName('Студия Люмьер')).toBe('studiya-lyumer');
    expect(slugifyName('  Салон «Локон» №1 ')).toBe('salon-lokon-1');
    expect(slugifyName('Ўсход і краса')).toBe('ushod-i-krasa');
  });

  it('returns an empty string when nothing is left', () => {
    expect(slugifyName('«»!!')).toBe('');
  });

  it('keeps 48 characters without a trailing hyphen', () => {
    const slug = slugifyName(`${'a'.repeat(47)} b`);
    expect(slug).toBe('a'.repeat(47));
  });
});

describe('draftSlugCandidates', () => {
  it('tries the brand, the brand with the location, then numbers', () => {
    const candidates = draftSlugCandidates('Lumiere', 'Центр');
    expect(candidates.slice(0, 4)).toEqual([
      'lumiere',
      'lumiere-tsentr',
      'lumiere-2',
      'lumiere-3',
    ]);
  });

  it('skips the location when it repeats the brand', () => {
    expect(draftSlugCandidates('Lumiere', 'Lumiere').slice(0, 2)).toEqual([
      'lumiere',
      'lumiere-2',
    ]);
  });

  it('falls back to a neutral address and drops reserved ones', () => {
    expect(draftSlugCandidates('!!!', '')[0]).toBe('salon');
    expect(draftSlugCandidates('App', '')).not.toContain('app');
  });

  it('keeps numbered addresses within 48 characters', () => {
    const candidates = draftSlugCandidates('x'.repeat(60), '');
    expect(candidates.every((slug) => slug.length <= 48)).toBe(true);
    expect(candidates[1]).toBe(`${'x'.repeat(46)}-2`);
  });
});
