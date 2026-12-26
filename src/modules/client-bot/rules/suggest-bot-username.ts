import { slugifyName } from '../../../shared/i18n/transliterate.js';

const SUFFIX = '_zapis_bot';
/** Telegram takes up to 32 characters. */
const MAX_LENGTH = 32;

/** «Локон» -> `lokon_zapis_bot`: the owner may change it in the window of Telegram. */
export function suggestBotUsername(brandName: string): string {
  const base = slugifyName(brandName, MAX_LENGTH)
    // Telegram wants a letter first.
    .replace(/^[-\d]+/, '')
    .slice(0, MAX_LENGTH - SUFFIX.length)
    .replace(/-+$/, '')
    .replaceAll('-', '_');
  return `${base || 'salon'}${SUFFIX}`;
}
