import regularExpressions from '../../../../shared/regular-expressions.js';
import { normalizeSearchText } from '../../../../shared/utils/search-text.js';

/**
 * What tells one service from another across businesses, which name them freely: words without case, «ё», punctuation and
 * extra spaces. No synonyms. Null: the name has no words.
 */
export function serviceNameKey(title: string): string | null {
  const words = normalizeSearchText(title)
    .split(regularExpressions.nonLetterOrDigit)
    .filter(Boolean);
  return words.join(' ') || null;
}
