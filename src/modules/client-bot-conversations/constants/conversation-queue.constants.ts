export const CONVERSATION_TIMER_QUEUE = 'client-bot-conversation-timer';
export const CONVERSATION_TIMER_QUEUE_OPTIONS = {
  policy: 'standard' as const,
  retryLimit: 5,
  retryDelay: 10,
  retryBackoff: true,
  expireInSeconds: 60,
  deleteAfterSeconds: 24 * 60 * 60,
  retentionSeconds: 3 * 24 * 60 * 60,
};
export const CONVERSATION_TIMER_CONCURRENCY = 2;
/** A job this late is lost: its repeats are over sooner. */
export const OVERDUE_MINUTES = 5;

export const CONVERSATION_EVENTS_QUEUE = 'client-bot-conversations';
