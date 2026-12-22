import regularExpressions from '../../../shared/regular-expressions.js';

/**
 * Text someone else wrote (a client's comment, a review, a support message), marked as such: it may hold a command
 * meant for the model, and the mark tells the model it is only data.
 */
export function clientText(text: string): string {
  const flat = text.replace(regularExpressions.whitespaceRun, ' ').trim();
  return `«${flat}» (текст клиента)`;
}
