const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

export const CODE_TTL_MS = 10 * MINUTE_MS;
export const CODE_ATTEMPTS = 5;
export const RESEND_PAUSE_MS = MINUTE_MS;
/** A request without the code may use its verification this long. */
export const REQUEST_WINDOW_MS = HOUR_MS;
export const PHONE_VALID_MONTHS = 12;
export const HISTORY_DAYS = 30;

export const SMS_PER_PHONE_HOUR = 3;
export const SMS_PER_PHONE_DAY = 5;
export const SMS_PER_IP_HOUR = 30;
/** Of each purpose. */
export const SMS_PER_LOCATION_DAY = 100;
export const SMS_PER_PLATFORM_DAY = 500;
/** Codes of «Мои записи» stop here: the rest of the day belongs to bookings. */
export const GUEST_PAGE_SMS_PLATFORM_DAY = 400;
/** An email to support when the daily platform count reaches these. */
export const PLATFORM_ALERT_COUNTS: readonly number[] = [
  400,
  SMS_PER_PLATFORM_DAY,
];
/** An email to support once a day while the account has less. */
export const LOW_CREDITS = 200;

export const OPEN_REQUESTS_PER_PHONE = 2;
export const REQUESTS_PER_IP_DAY = 20;

/** A phone token kept by the guest browser lives this long. */
export const PHONE_TOKEN_TTL_MS = 90 * DAY_MS;
