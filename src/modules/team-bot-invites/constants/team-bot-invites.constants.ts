/** Clients on one screen of the bot. */
export const INVITES_SHOWN = 5;

/** A shorter window fits hardly any visit. */
export const MIN_WINDOW_MINUTES = 30;

/** Who was last here longer ago is not a client any more. */
export const LAST_VISIT_DAYS = 365;

/** From this many visits the client has a rhythm of their own. */
export const RHYTHM_VISITS = 3;

/** Without a known term it is time after this many days. */
export const NO_TERM_DAYS = 30;

/** Half a year: they come last. */
export const GONE_DAYS = 180;

/** «Уже позвали»: two people do not write to one client. */
export const INVITED_DAYS = 14;

/** «Не звать месяц» */
export const PAUSED_DAYS = 30;

/** Telegram copies no longer text by a button. */
export const INVITE_TEXT_LENGTH = 256;
