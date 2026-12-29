import { phoneSearchPatterns } from '../phone/phone-search-patterns.js';
import regularExpressions from '../regular-expressions.js';

/** Fewest digits that make a search term a phone. */
const PHONE_DIGITS = 3;
/** Length of a taxpayer number (УНП). */
const TAX_ID_DIGITS = 9;

/** Text as the platform searches compare it: without case, «ё» as «е», single spaces. */
export function normalizeSearchText(value: string): string {
  return value.toLowerCase().replaceAll('ё', 'е').replace(/\s+/g, ' ').trim();
}

/** `LIKE` pattern of a text anywhere in a value. */
export function containsPattern(text: string): string {
  return `%${escapeLike(text)}%`;
}

/** `LIKE` pattern of a text a value starts with. */
export function prefixPattern(text: string): string {
  return `${escapeLike(text)}%`;
}

/** `LIKE` treats `%`, `_` and the backslash as special: typed ones match themselves. */
function escapeLike(text: string): string {
  return text.replace(regularExpressions.likeSpecialChars, '\\$&');
}

/**
 * Digit strings of a term typed as a phone; a stored phone matches when its digits contain any of them.
 * «80 29…» is also read as «37529…». Empty when the term is not a phone.
 */
export function phoneSearchNeedles(value: string): string[] {
  if (!regularExpressions.phoneLike.test(value.trim())) return [];
  const digits = value.replace(regularExpressions.nonDigit, '');
  if (digits.length < PHONE_DIGITS) return [];
  const { contains, trunkPrefixes } = phoneSearchPatterns(digits);
  return [
    ...new Set([contains, ...trunkPrefixes.map((prefix) => prefix.slice(1))]),
  ];
}

/** The nine digits of a term typed as a taxpayer number, or null. */
export function taxIdSearchDigits(value: string): string | null {
  if (!regularExpressions.phoneLike.test(value.trim())) return null;
  const digits = value.replace(regularExpressions.nonDigit, '');
  return digits.length === TAX_ID_DIGITS ? digits : null;
}
