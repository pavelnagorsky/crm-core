import {
  containsPattern,
  normalizeSearchText,
  phoneSearchNeedles,
  taxIdSearchDigits,
} from './search-text.js';

describe('search text', () => {
  it('ignores case, «ё» and extra spaces', () => {
    expect(normalizeSearchText('  Алёна   СЕМЁНОВА ')).toBe('алена семенова');
  });

  it('keeps LIKE characters literal', () => {
    expect(containsPattern('50%_\\')).toBe('%50\\%\\_\\\\%');
  });

  it('keeps the digits of a phone and reads «80 29» as «37529»', () => {
    expect(phoneSearchNeedles('+375 (29) 111-22-33')).toEqual(['375291112233']);
    expect(phoneSearchNeedles('80 29 111-22-33')).toEqual([
      '80291112233',
      '375291112233',
    ]);
    expect(phoneSearchNeedles('111-22-33')).toEqual(['1112233']);
  });

  it('does not read words or two digits as a phone', () => {
    expect(phoneSearchNeedles('Студия 12345')).toEqual([]);
    expect(phoneSearchNeedles('29')).toEqual([]);
    expect(phoneSearchNeedles('anna1990@example.com')).toEqual([]);
  });

  it('reads nine digits as a taxpayer number', () => {
    expect(taxIdSearchDigits('191 234 567')).toBe('191234567');
    expect(taxIdSearchDigits('19123456')).toBeNull();
    expect(taxIdSearchDigits('УНП 191234567')).toBeNull();
  });
});
