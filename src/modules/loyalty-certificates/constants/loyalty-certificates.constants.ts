/** A validity extension reaches at most this many years from today in the account zone. */
export const CERTIFICATE_EXTEND_MAX_YEARS = 3;

/** Accounts the expiry job handles per round; each runs in its own transaction. */
export const CERTIFICATE_EXPIRY_BATCH_SIZE = 100;

/** The expiring notice goes out from this local hour of the account zone (12:00). */
export const CERTIFICATE_EXPIRING_NOTICE_HOUR = 12;

/** Longest note on a certificate action (client change, extension, void). */
export const CERTIFICATE_REASON_MAX_LENGTH = 500;

/** Entries of the journal page when the request names no size. */
export const CERTIFICATE_ENTRIES_DEFAULT_PAGE_SIZE = 25;

/** The pg-boss queue (and the inbox consumer) of the domain events certificate notices react to. */
export const CERTIFICATE_EVENTS_QUEUE = 'loyalty-certificates.events';
