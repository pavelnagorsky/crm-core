const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

/** «12 февраля спишем» goes out this many days before the charge. */
export const ANNOUNCE_DAYS = [3];
export const ANNOUNCE_DAYS_YEAR = [14, 3];

/** Nothing is charged sooner than this after the owners were told. */
export const ANNOUNCED_FOR_MS = DAY;

/** A higher price is charged this long after the owners were told, not sooner. */
export const PRICE_NOTICE_MS = 14 * DAY;

/** Days after the first refusal. */
export const RETRY_DAYS = [1, 3];

/** The provider does not know a charge we have sent: it is sent again no sooner. */
export const CHARGE_REPEAT_MS = HOUR;

/** The end of a charge is asked for this long. */
export const CHARGE_CHECKS_MS = 8 * DAY;

/** A charge that has not begun by now is held up by something: the usual reminders are of use again. */
export const CHARGE_LATE_MS = HOUR;
