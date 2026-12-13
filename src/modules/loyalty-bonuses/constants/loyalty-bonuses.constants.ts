/** The pg-boss queue (and inbox consumer) of every event the bonuses react to (docs/loyalty-stage2-api.md, section 16). */
export const LOYALTY_BONUSES_EVENTS_QUEUE = 'loyalty-bonuses.events';

/** Levels of a program, the first one included. */
export const BONUS_LEVELS_MAX = 5;

/** Longest level name. */
export const BONUS_LEVEL_NAME_MAX_LENGTH = 40;

/** Highest level threshold. */
export const BONUS_LEVEL_THRESHOLD_MAX = '10000000.00';

/** Purchases of this many months count towards a level; a level holds this long. */
export const BONUS_LEVEL_MONTHS = 12;

/** Bonus accounts of one transaction of the level recount. */
export const BONUS_LEVEL_RECOUNT_BATCH = 100;

/** Full months the average check of the setup hints is taken over. */
export const BONUS_PREVIEW_MONTHS = 3;

/** Months of purchases the backfill writes: the level window plus a month of margin. */
export const BONUS_BACKFILL_MONTHS = 13;

/** Days before the burn day and the review day the client is told (docs/loyalty-stage2-api.md, section 9). */
export const BONUS_NOTICE_DAYS = 14;

/** Hour of the brand zone from which the day's expiry and level review run. */
export const BONUS_EXPIRY_HOUR = 3;

/** Hour of the brand zone from which the day's notices go. */
export const BONUS_NOTICE_HOUR = 12;

/** Accounts of one read of the daily job; each is handled in its own transaction. */
export const BONUS_DAILY_BATCH = 100;

/** Clients of one manual grant or deduction. */
export const BONUS_ADJUSTMENT_MAX_CLIENTS = 500;

/** Largest manual grant or deduction per client. */
export const BONUS_ADJUSTMENT_MAX_AMOUNT = 100_000;

/** Longest reason of a manual grant or deduction. */
export const BONUS_ADJUSTMENT_REASON_MAX_LENGTH = 500;

/** Longest request key of a manual grant or deduction. */
export const BONUS_ADJUSTMENT_KEY_MAX_LENGTH = 120;

/** Journal lines of one page of the client card. */
export const BONUS_ENTRIES_PAGE_SIZE = 20;
