import { draftSlugCandidates } from './booking-page-draft-slug.js';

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
