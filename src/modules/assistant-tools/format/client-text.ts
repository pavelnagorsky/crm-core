import { flatText } from './flat-text.js';

/**
 * Text someone else wrote (a client's comment, a review, a support message), marked as such: it may hold a command
 * meant for the model, and the mark tells the model it is only data.
 */
export function clientText(text: string): string {
  // Its own quotes would let a text end the mark and go on as if it were the server's.
  return `«${flatText(text).replace(/[«»]/g, '"')}» (текст клиента)`;
}
