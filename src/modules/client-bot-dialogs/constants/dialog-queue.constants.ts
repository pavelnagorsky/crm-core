export const CLIENT_BOT_DIALOG_QUEUE = 'client-bot-dialog';

export const CLIENT_BOT_MUTED_QUEUE = 'client-bot-dialog-muted';

/** A repeat pays for nothing twice: it finds `answerAt` taken by the first run, whose request the cron closes. */
export const CLIENT_BOT_DIALOG_QUEUE_OPTIONS = {
  policy: 'standard' as const,
  retryLimit: 3,
  retryDelay: 3,
  expireInSeconds: 90,
  deleteAfterSeconds: 60 * 60,
  // The questions of an outage are answered after it.
  retentionSeconds: 24 * 60 * 60,
};
export const DIALOG_WORKER_CONCURRENCY = 10;
export const DIALOG_POLLING_SECONDS = 0.5;

/** People write in short messages one after another: one answer to all of them. */
export const ANSWER_DELAY_MS = 2_000;
/** The previous answer is still being stopped. */
export const BUSY_RETRY_MS = 1_000;
/** The whole answer: all steps of the model and the tools. */
export const DIALOG_ANSWER_TIMEOUT_MS = 60_000;
export const DIALOG_STOP_CHECK_MS = 1_000;
/** Telegram hides «печатает…» after 5 seconds. */
export const TYPING_REPEAT_MS = 4_000;
export const DIALOG_LOST_AFTER_SECONDS = 90;
export const LOST_DIALOGS_PER_RUN = 100;
/** A dialogue still without an answer: its question was stopped, and somebody else has answered. */
export const EMPTY_DIALOG_MINUTES = 15;
/** A dialogue with so many stopped answers is not returned. */
export const RETURNED_RUNS = 5;
