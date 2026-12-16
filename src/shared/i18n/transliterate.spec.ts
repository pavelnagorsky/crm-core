import { slugifyName } from './transliterate.js';

describe('slugifyName', () => {
  it('writes Cyrillic in Latin letters and joins words with hyphens', () => {
    expect(slugifyName('Студия Люмьер', 48)).toBe('studiya-lyumer');
    expect(slugifyName('  Салон «Локон» №1 ', 48)).toBe('salon-lokon-1');
    expect(slugifyName('Ўсход і краса', 48)).toBe('ushod-i-krasa');
  });

  it('reads capital letters as small ones', () => {
    expect(slugifyName('НЕМИГА ЁЖ ЩИ', 48)).toBe('nemiga-ezh-schi');
    expect(slugifyName('ПОБЕДИТЕЛЕЙ', 48)).toBe('pobediteley');
  });

  it('returns an empty string when nothing is left', () => {
    expect(slugifyName('«»!!', 48)).toBe('');
  });

  it('keeps the limit without a trailing hyphen', () => {
    expect(slugifyName(`${'a'.repeat(47)} b`, 48)).toBe('a'.repeat(47));
    expect(slugifyName(`${'a'.repeat(43)} b`, 44)).toBe('a'.repeat(43));
  });
});
