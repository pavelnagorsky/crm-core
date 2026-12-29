export const HOUR_MS = 60 * 60_000;
export const DAY_MS = 24 * HOUR_MS;
/** The link that starts a creation. */
export const CREATION_TTL_MS = 30 * 60_000;
/** `?start=nb_<token>` of the team bot. */
export const CREATION_PREFIX = 'nb_';
/** A confirmed phone nobody books with is forgotten. */
export const PHONE_TTL_MONTHS = 12;
/** A link that opens a booking works once and this long. */
export const BOOKING_LINK_TTL_MS = 7 * DAY_MS;
/** The conversation is kept this long. */
export const MESSAGE_RETENTION_DAYS = 30;
/** The bot of a person who is no longer an owner works this long. */
export const LOST_OWNER_DAYS = 14;
/** What a person said this long before a question for the salon belongs to it. */
export const WORDS_BEFORE_MS = HOUR_MS;
/** Length of ClientBotChat.name. */
export const PERSON_NAME_LENGTH = 130;
/** Length of ClientBotMessage.text. */
export const MESSAGE_TEXT_LENGTH = 4000;
/** Bots in one call of the process. */
export const CHECK_BATCH = 20;
/** The own logo of a bot. */
export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const LOGO_MIME_TYPES: readonly string[] = [
  'image/jpeg',
  'image/png',
  'image/webp',
];
/** A photo of a client. */
export const PHOTO_MAX_BYTES = 10 * 1024 * 1024;
/** The queue of all salons sends about 10 a second; answers to people need room beside a mailing. */
export const MAILING_PER_SECOND = 5;
/** Last words of a replaced bot, written this many at once. */
export const FAREWELL_BATCH = 1000;
/** Everyone in a replaced bot gets a message: more than the usual 5 seconds. */
export const CHANGE_TIMEOUT = { timeout: 60_000 };
/** The note for a button that means nothing any more. */
export const OLD_BUTTON = 'Эта кнопка уже не работает. Откройте «Мои записи»';

/** The booking page opened from a chat brings its booking back within this time. */
export const PAGE_CODE_TTL_MS = 24 * HOUR_MS;
/** A code with less time left is not given out again. */
export const PAGE_CODE_REUSE_MS = 12 * HOUR_MS;
/** ClientBotPageCode.code. */
export const PAGE_CODE_LENGTH = 24;
