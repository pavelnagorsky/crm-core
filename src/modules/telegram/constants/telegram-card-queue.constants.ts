export const TELEGRAM_CARD_QUEUE = 'telegram-card';
/** Jobs given up after the last attempt: they go back to the queue on the hourly replay. */
export const TELEGRAM_CARD_DEAD_LETTER_QUEUE = 'telegram-card-failed';

const JOB_RETENTION = {
  deleteAfterSeconds: 24 * 60 * 60,
  retentionSeconds: 3 * 24 * 60 * 60,
};

export const TELEGRAM_CARD_DEAD_LETTER_OPTIONS = JOB_RETENTION;

/**
 * `singleton`: one active job per singleton key (the card), any number of waiting and retried ones. So a refresh that
 * comes while the card is being sent waits for it and then reads the fresh state, and a card is never sent twice.
 */
export const TELEGRAM_CARD_QUEUE_OPTIONS = {
  ...JOB_RETENTION,
  policy: 'singleton' as const,
  retryLimit: 5,
  retryDelay: 10,
  retryBackoff: true,
  /** Longer than OUTBOX_TIMEOUT_MS with room for the database. */
  expireInSeconds: 60,
};

export const TELEGRAM_CARD_WORKER_CONCURRENCY = 5;
/** The shortest idle poll of pg-boss, as for domain events: a person waits for the card after a press. */
export const TELEGRAM_CARD_WORKER_POLLING_SECONDS = 0.5;
export const OUTBOX_TIMEOUT_MS = 15_000;
/** Longest pause Telegram may ask for before the next attempt. */
export const MAX_POSTPONE_SECONDS = 60 * 60;
/** News to the previous chat about another Telegram is pointless later. */
export const REPLACED_NOTICE_TTL_MS = 24 * 60 * 60_000;
