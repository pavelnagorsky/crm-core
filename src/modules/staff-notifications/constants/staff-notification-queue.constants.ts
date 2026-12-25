export const STAFF_NOTIFICATION_QUEUE = 'staff-notification-deliver';
/** Jobs given up after the last attempt: they go back to the queue on the hourly replay. */
export const STAFF_NOTIFICATION_DEAD_LETTER_QUEUE =
  'staff-notification-deliver-failed';

const JOB_RETENTION = {
  /** A job only carries the notification id. */
  deleteAfterSeconds: 24 * 60 * 60,
  retentionSeconds: 3 * 24 * 60 * 60,
};

export const STAFF_NOTIFICATION_DEAD_LETTER_OPTIONS = JOB_RETENTION;

export const STAFF_NOTIFICATION_QUEUE_OPTIONS = {
  ...JOB_RETENTION,
  retryLimit: 3,
  retryDelay: 30,
  retryBackoff: false,
  expireInSeconds: 60,
};

export const STAFF_NOTIFICATION_WORKER_CONCURRENCY = 3;

/** A colleague's change waits this long for the next one, as CLIENT_NOTICE_DELAY_MS for clients. */
export const STAFF_CHANGE_DELAY_MS = 2 * 60_000;
/** Notifications are read within days; the audit log keeps the history. */
export const STAFF_NOTIFICATION_RETENTION_DAYS = 14;
/** A mark of a sent weekly summary matters only on its Monday. */
export const WEEK_SUMMARY_RUN_RETENTION_DAYS = 60;

/** The domain events queue of staff notifications: its own retries, apart from other subscribers. */
export const STAFF_NOTIFICATION_EVENTS_QUEUE = 'staff-notifications.events';

/** Cards of a booking in Telegram follow it: apart from the notifications, so neither waits for the other. */
export const STAFF_BOOKING_CARDS_QUEUE = 'staff-notifications.booking-cards';
