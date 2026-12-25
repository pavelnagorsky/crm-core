import { textStart } from '../../../shared/utils/text-start.js';
import { flatText } from './flat-text.js';

/** The gist is at the start, and a page of long texts does not fit into one answer. */
const SHOWN_LENGTH = 300;

/** The start of a long text, on one line. */
export function shortText(text: string): string {
  const flat = flatText(text);
  return flat.length > SHOWN_LENGTH
    ? `${textStart(flat, SHOWN_LENGTH).trimEnd()}...`
    : flat;
}
