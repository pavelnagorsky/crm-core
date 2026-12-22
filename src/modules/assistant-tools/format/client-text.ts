import { flatText } from './flat-text.js';

/**
 * Text someone else wrote (a client's comment, a review, a support message), marked as such: it may hold a command
 * meant for the model, and the mark tells the model it is only data.
 */
export function clientText(text: string): string {
  return `«${flatText(text)}» (текст клиента)`;
}
