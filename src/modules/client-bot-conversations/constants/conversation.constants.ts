/** `ClientBotMessage.kind` of an answer of the salon, payload `StaffAnswerPayload`. */
export const STAFF_ANSWER_KIND = 'STAFF_ANSWER';
export const MINUTE_MS = 60_000;
/** Working minutes without an answer before everyone is told again. */
export const REMIND_MINUTES = 15;
/** Working minutes without an answer before the client gets the phone and the bot answers again. */
export const PHONE_MINUTES = 60;
/** The salon is closed, yet a person has just written: the bot waits for them this long. */
export const STAFF_GRACE_MS = 15 * MINUTE_MS;
/** The client says nothing to the answer of the salon. */
export const SILENCE_MS = 2 * 60 * MINUTE_MS;
/** «Администратор» was pressed, and the next text goes to a person. Later it is an ordinary one. */
export const ADMIN_PROMPT_MS = 60 * MINUTE_MS;
/** New questions of people without a confirmed phone, per business. */
export const GUEST_QUESTIONS_PER_DAY = 20;
/** What the card of the team shows of the client. */
export const CARD_TEXTS = 3;
export const CARD_TEXT_LENGTH = 700;
/** A reply to «Напишите ответ» finds its question this long. */
export const PROMPT_DAYS = 1;
/** As long as the messages themselves. */
export const CONVERSATION_RETENTION_DAYS = 30;
/** Fits a message of Telegram together with «Администратор». */
export const REPLY_LENGTH = 4000;
/** Pieces of one look and lines of an answer: far more than a person writes, less than Telegram refuses. */
export const REPLY_PARTS = 400;
export const LINK_LENGTH = 2000;
/** Telegram takes a picture by its address up to this size. */
export const REPLY_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** Who the client sees behind an answer of the salon. */
export const STAFF_AUTHOR = 'Администратор';
/** Changes of one conversation at the same moment; more means something is wrong. */
export const CHANGE_ATTEMPTS = 5;
