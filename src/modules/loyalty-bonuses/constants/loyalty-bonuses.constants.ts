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
