import regularExpressions from '../../../shared/regular-expressions.js';

/** Text on one line: runs of spaces and line breaks become one space. */
export function flatText(text: string): string {
  return text.replace(regularExpressions.whitespaceRun, ' ').trim();
}
