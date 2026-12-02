export const SMS_QUEUE = 'sms-send';
/** Jobs pg-boss gave up on outside the worker (an attempt cut off by a restart). */
export const SMS_DEAD_LETTER_QUEUE = 'sms-send-failed';

/** A network failure before the service took the message is retried 3 times, a minute apart. */
export const SMS_RETRY_LIMIT = 3;

const JOB_RETENTION = {
  /** A job only carries the message id. */
  deleteAfterSeconds: 24 * 60 * 60,
  retentionSeconds: 7 * 24 * 60 * 60,
};

export const SMS_QUEUE_OPTIONS = {
  ...JOB_RETENTION,
  retryLimit: SMS_RETRY_LIMIT,
  retryDelay: 60,
  retryBackoff: false,
  /** Gateway timeouts are well below this. */
  expireInSeconds: 120,
};

export const SMS_DEAD_LETTER_OPTIONS = JOB_RETENTION;

export const SMS_WORKER_CONCURRENCY = 3;
/** A queued SMS without a job (the queue was down) is handed to the queue after this. */
export const SMS_ORPHAN_AFTER_MS = 60_000;
export const SMS_ORPHAN_BATCH = 100;
export const SMS_LOG_RETENTION_MONTHS = 12;

/** Statuses are asked for 48 hours after sending, 50 ids per request. */
export const SMS_STATUS_WINDOW_MS = 48 * 60 * 60_000;
export const SMS_STATUS_BATCH = 50;
/** Most messages of one location checked in one run. */
export const SMS_STATUS_PER_LOCATION = 500;

/** Test SMS per location per hour. */
export const SMS_TEST_LIMIT = 5;
export const SMS_TEST_WINDOW_MS = 60 * 60_000;

/** Our codes of a message that was not sent; the rest are SmsErrorCode values. */
export const SMS_ERROR_NO_SENDER = 'NO_SENDER';
export const SMS_ERROR_AUTH_FAILED = 'AUTH_FAILED';
/** Kept on a QUEUED message between network retries. */
export const SMS_ERROR_UNAVAILABLE = 'UNAVAILABLE';
