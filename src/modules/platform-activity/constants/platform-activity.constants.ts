// The thresholds of the business stages. After a change run `yarn platform-activity:backfill`.

/** «Работает»: enough new bookings and direct sales, spread over enough days of the window. */
export const WORKING_WINDOW_DAYS = 14;
export const WORKING_MIN_ACTIONS = 5;
export const WORKING_MIN_ACTIVE_DAYS = 3;
/** «Затих»: the last activity is more than this many days ago. */
export const QUIET_AFTER_DAYS = 14;

/** `bookings30`, `sales30` and the features a business used. */
export const SUMMARY_WINDOW_DAYS = 30;

/** Days computed again every hour: any zone's today and yesterday. */
export const HOURLY_DAYS = 2;
/** Days computed again every night: what a stopped worker missed and what was cancelled later. */
export const NIGHTLY_DAYS = 14;
