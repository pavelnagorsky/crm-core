const JOB_RETENTION = {
  deleteAfterSeconds: 24 * 60 * 60,
  retentionSeconds: 3 * 24 * 60 * 60,
};

export const CLIENT_BOT_MESSAGE_QUEUE = 'client-bot-message';
/** `singleton`: one active job per message, so it is never sent twice by two workers. */
export const CLIENT_BOT_MESSAGE_QUEUE_OPTIONS = {
  ...JOB_RETENTION,
  policy: 'singleton' as const,
  retryLimit: 5,
  retryDelay: 10,
  retryBackoff: true,
  /** Longer than PROCESS_TIMEOUT_MS with room for the database. */
  expireInSeconds: 60,
};
export const CLIENT_BOT_MESSAGE_WORKER_CONCURRENCY = 5;

/** Setup and teardown of a bot in Telegram. */
export const CLIENT_BOT_SETUP_QUEUE = 'client-bot-setup';
export const CLIENT_BOT_SETUP_QUEUE_OPTIONS = {
  ...JOB_RETENTION,
  policy: 'singleton' as const,
  retryLimit: 5,
  retryDelay: 30,
  retryBackoff: true,
  expireInSeconds: 120,
};

export const CLIENT_BOT_POLLING_SECONDS = 0.5;
export const PROCESS_TIMEOUT_MS = 15_000;
/** Loads a logo and calls Telegram several times. */
export const SETUP_TIMEOUT_MS = 60_000;
/** The process shows «печатает…» for nobody longer than this. */
export const TYPING_TIMEOUT_MS = 3_000;
/** Whoever wrote the message sends it at once; the job picks up what a crash left. */
export const INLINE_GRACE_SECONDS = 15;
/** A sender that has not answered by then is gone. */
export const CLAIM_MS = 60_000;
/** A step of a person that is not answered by then was cut short; longer than the process waits. */
export const ANSWER_MS = 30_000;
/** Telegram keeps refusing a message this long: it goes another way. */
export const GIVE_UP_MS = 30 * 60_000;

export const CLIENT_BOT_BRAND_QUEUE = 'client-bot-brand';
