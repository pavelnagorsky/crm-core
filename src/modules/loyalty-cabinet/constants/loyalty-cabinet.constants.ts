/** A validity extension reaches at most this many years from today in the account zone. */
export const ACCOUNT_EXTEND_MAX_YEARS = 3;

/** Accounts the expiry job handles per round; each runs in its own transaction. */
export const LOYALTY_EXPIRY_BATCH_SIZE = 100;

/** The expiring notice and the staff summary go out from this local hour of the account zone (12:00). */
export const LOYALTY_EXPIRING_NOTICE_HOUR = 12;

/** Injection token of the expiry handlers, one per account type (`LoyaltyExpiryHandler`). */
export const LOYALTY_EXPIRY_HANDLERS = Symbol('LOYALTY_EXPIRY_HANDLERS');

/** Options of the transaction of one cabinet operation or one expiry step. */
export const LOYALTY_CABINET_TRANSACTION = { maxWait: 5_000, timeout: 30_000 } as const;
