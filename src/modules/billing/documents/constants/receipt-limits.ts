export const RECEIPT_TIMEOUT_MS = 10_000;
export const RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

/** A receipt nobody could copy for so long will not come. */
export const RECEIPT_RETRY_DAYS = 7;
/** So many broken ones in a run: the rest wait for the next. */
export const RECEIPT_FAILURES = 5;
