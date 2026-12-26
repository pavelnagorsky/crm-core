import {
  FOR_WHOM_LENGTH,
  NAME_LENGTH,
} from '../constants/client-bot-booking.constants.js';

const LETTER = /\p{L}/u;
const NOT_NAME = /[^\p{L}\p{M}\s'’.-]/gu;
const MAX_NAME_WORDS = 4;

/** A name for the booking from the profile in Telegram: without emoji and signs. Null: there are no letters. */
export function profileName(name: string): string | null {
  const clean = tidy(name.replace(NOT_NAME, ' ')).slice(0, NAME_LENGTH).trim();
  return LETTER.test(clean) ? clean : null;
}

/** The answer to «Напишите, как вас зовут»; null: the person writes about something else. */
export function typedName(text: string): string | null {
  const clean = tidy(text);
  const isName =
    LETTER.test(clean) &&
    clean.length <= NAME_LENGTH &&
    clean.split(' ').length <= MAX_NAME_WORDS &&
    clean.replace(NOT_NAME, '') === clean;
  return isName ? clean : null;
}

/** The answer to «Для кого запись?»: «дочь Маша, 7 лет»; null: it is a question or a story. */
export function typedForWhom(text: string): string | null {
  const clean = tidy(text);
  const isPerson =
    LETTER.test(clean) &&
    clean.length <= FOR_WHOM_LENGTH &&
    !clean.includes('?');
  return isPerson ? clean : null;
}

function tidy(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
