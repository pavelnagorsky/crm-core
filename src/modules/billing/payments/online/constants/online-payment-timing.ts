const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** How long a person may pay on an opened page. */
export const PAGE_LIFETIME_MS = 3 * HOUR;

/** How long the end of a charge of a card may stay unknown. */
export const CHARGE_LIFETIME_MS = 24 * HOUR;

/** An open page is offered again while it has at least this long to live. */
export const PAGE_REUSE_MARGIN_MS = 10 * MINUTE;

/** A provider answers a request to open a page sooner; after that nobody has the address. */
export const PAGE_OPENING_MS = MINUTE;

/** After «may I take this money?» the money may be moving, so the payment is left alone. */
export const AUTHORIZED_HOLD_MS = 15 * MINUTE;

/** We go on asking this long after a page has closed: money may turn up late. */
export const LATE_MONEY_MS = 24 * HOUR;

export const FIRST_CHECK_MS = 2 * MINUTE;
export const LAST_CHECK_MS = HOUR;

/** A check taken by the job is repeated no sooner, even if the process died on it. */
export const CHECK_CLAIM_MS = 5 * MINUTE;
export const CHECKS_PER_RUN = 50;
/** Shorter than the claim: what is not reached is not checked twice at once. */
export const CHECK_RUN_MS = 4 * MINUTE;

/** A command with the same id is sent again no later: a provider remembers our ids for a day. */
export const LAST_REPEAT_MS = 23 * HOUR;

/** What the provider still does not know so long after the last try has never begun. */
export const NEVER_BEGAN_MS = 25 * HOUR;
