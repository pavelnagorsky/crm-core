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

/** One «Напомнить» request takes up to this many accounts. */
export const LOYALTY_REMINDER_MAX_ACCOUNTS = 200;

/** A client reminded within this many hours is shown as «already reminded» in the bulk dialog. */
export const LOYALTY_REMINDER_RECENT_HOURS = 24;

/** The list «Сгорят» looks this many days ahead unless asked otherwise, and at most this many. */
export const LOYALTY_EXPIRING_DEFAULT_DAYS = 30;
export const LOYALTY_EXPIRING_MAX_DAYS = 90;
