const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/** Calls per connection; the per-IP limit of Nest is off on /mcp (programs share addresses). */
export const TOOL_LIMITS = {
  salonPerMinute: { limit: 60, windowMs: MINUTE_MS },
  platformPerHour: { limit: 600, windowMs: HOUR_MS },
  dayWindowMs: DAY_MS,
  /** Write tools a day per connection: a model in a loop, or a command hidden in a client text, stops here. */
  actionsPerDay: 100,
  /** Of them, cancellations and moves: what the client feels at once. */
  cancelsOrMovesPerDay: 30,
} as const;

/** The call log is kept this long; daily totals stay forever. */
export const TOOL_CALL_RETENTION_DAYS = 90;

/** Days of totals on the admin page. */
export const AI_USAGE_WINDOW_DAYS = 30;

/** A brand counts as active with calls in this many last days. */
export const AI_USAGE_ACTIVE_DAYS = 7;

/** Rows of one list answer. */
export const TOOL_PAGE_SIZE = 20;
