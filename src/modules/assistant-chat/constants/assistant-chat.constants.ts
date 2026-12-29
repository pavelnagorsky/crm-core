export const ASSISTANT_REQUEST_QUEUE = 'assistant-request';

/** A repeat would pay for the model twice, so there is none: the cron closes what a stopped worker left. */
export const ASSISTANT_REQUEST_QUEUE_OPTIONS = {
  policy: 'standard' as const,
  retryLimit: 0,
  expireInSeconds: 90,
  deleteAfterSeconds: 60 * 60,
  retentionSeconds: 60 * 60,
};
export const ASSISTANT_WORKER_CONCURRENCY = 5;
export const ASSISTANT_WORKER_POLLING_SECONDS = 0.5;

/** The whole answer: all steps of the model and the tools. */
export const ANSWER_TIMEOUT_MS = 60_000;
export const RUNNING_LOST_AFTER_SECONDS = 90;
export const QUEUED_LOST_AFTER_SECONDS = 5 * 60;
export const LOST_PER_RUN = 100;

export const MAX_STEPS = 6;
/** An admin first looks for the operation of the API and reads its schema. */
export const ADMIN_MAX_STEPS = 10;
export const MAX_TOOL_CALLS_PER_STEP = 5;
/** Characters of one tool answer the model reads. */
export const TOOL_ANSWER_LIMIT = 12_000;
/** Of all tool answers to one question: every step sends them again. */
export const TOOL_ANSWERS_LIMIT = 48_000;
export const ANSWER_LIMIT = 3_500;
export const QUESTION_LIMIT = 2_000;
/** Of several messages written one after another. */
export const JOINED_LIMIT = 6_000;

/** After that a press first checks whether the action is still possible. */
export const ACTION_LIFETIME_MINUTES = 15;
/** An action still running after that was cut off by a restart: nobody knows how it ended. */
export const ACTION_LOST_AFTER_SECONDS = 60;

/** «Нет» or a bare day after that is not about the last answer any more. */
export const WAITS_FOR_MINUTES = 10;

/** What the model remembers. */
export const HISTORY_REQUESTS = 10;
export const HISTORY_HOURS = 2;

/** Of one person: against a loop and a stolen phone, not a tariff. */
export const REQUESTS_PER_DAY = 200;
export const TEXT_RETENTION_DAYS = 30;

/** Telegram hides a draft after 30 seconds. */
export const DRAFT_REPEAT_MS = 20_000;
export const STOP_CHECK_MS = 1_000;
