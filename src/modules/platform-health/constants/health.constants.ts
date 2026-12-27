/** How long the page waits for Grafana or for one of its own sources. */
export const HEALTH_TIMEOUT_MS = 3000;
export const ANNOTATIONS_LIMIT = 5000;

/** A rule is stale after two missed runs of its group and this much more. */
export const RULE_STALE_GRACE_MS = 3 * 60_000;
/** Instants of one problem closer than this are one incident. */
export const INCIDENT_GAP_MS = 5 * 60_000;

export const SCRAPE_FRESH_MS = 2 * 60_000;
/** Some crons run every minute. */
export const CRON_FRESH_MS = 10 * 60_000;
export const BACKUP_FRESH_MS = 26 * 60 * 60_000;
export const DAY_MS = 24 * 60 * 60_000;
/** The last successful SMS or answer of the AI confirms a row this long. */
export const LAST_SUCCESS_MS = 7 * DAY_MS;

/** SMS codes: the latest ones all failed. */
export const SMS_CODES_FAILED_IN_ROW = 3;
/** Fewer salons with failures are their own matter. */
export const SMS_FAILING_SALONS = 3;

export const AI_FAILED_MIN = 3;
export const AI_FAILED_WARNING_SHARE = 0.2;
export const AI_FAILED_DOWN_SHARE = 0.5;
