/** A link that connects a Telegram lives this long and works once. */
export const LINK_TOKEN_TTL_MS = 10 * 60_000;
/** Of the bot's access token: enough for one update. */
export const BOT_SESSION_SECONDS = 10 * 60;
/** An older message is not updated any more. */
export const CARD_RETENTION_DAYS = 14;
/** Length of TelegramLink.name. */
export const TELEGRAM_NAME_LENGTH = 130;
/** What a screen waits for and what was typed on it is forgotten after this. */
export const SCREEN_STATE_MINUTES = 10;
/** Length of TelegramLink.askedText. */
export const ASKED_TEXT_LENGTH = 500;
export const RECENT_BRANDS = 5;
/** After that «её» and «этот день» are not about the last screen any more. */
export const OPENED_FOR_MINUTES = 30;
/** People write to Klendo here; the bot is a process of klendo-bots. */
export const SUPPORT_BOT_URL = 'https://t.me/klendo_support_bot';
