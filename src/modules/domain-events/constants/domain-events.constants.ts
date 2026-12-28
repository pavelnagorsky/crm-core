/** The channel of the `domain_event_notify` trigger: one NOTIFY per committed inserting statement. */
export const DOMAIN_EVENT_NOTIFY_CHANNEL = 'domain_event';
/** NOTIFYs within this window wake the relay once. */
export const DOMAIN_EVENT_NOTIFY_DEBOUNCE_MS = 20;
/** The backstop poll of the relay: catches what a lost LISTEN connection missed. */
export const DOMAIN_EVENT_RELAY_POLL_MS = 10_000;
/** Reconnect delays of the LISTEN connection: double from the first to the last. */
export const DOMAIN_EVENT_LISTEN_RETRY_MS = 1_000;
export const DOMAIN_EVENT_LISTEN_RETRY_MAX_MS = 30_000;
/** Events the relay moves in one transaction. */
export const DOMAIN_EVENT_RELAY_BATCH = 100;
/** Handed over events are kept this long: the log of what happened, and a way to replay one. */
export const DOMAIN_EVENT_RETENTION_DAYS = 30;

/** A subscriber queue: retried with backoff, a job only lives while it is useful. */
export const DOMAIN_EVENT_QUEUE_OPTIONS = {
  deleteAfterSeconds: 3 * 24 * 60 * 60,
  retentionSeconds: 3 * 24 * 60 * 60,
  retryLimit: 5,
  retryDelay: 10,
  retryBackoff: true,
  expireInSeconds: 120,
};

/**
 * The dead-letter queue of a subscriber: pg-boss copies a job there after its last attempt. Nobody
 * works it; the job waits for a person (`yarn events:replay`) as long as its event is kept.
 */
export const DOMAIN_EVENT_DEAD_LETTER_OPTIONS = {
  retentionSeconds: DOMAIN_EVENT_RETENTION_DAYS * 24 * 60 * 60,
  deleteAfterSeconds: DOMAIN_EVENT_RETENTION_DAYS * 24 * 60 * 60,
};

export function deadLetterQueueOf(queue: string): string {
  return `${queue}.dead-letter`;
}

export const DOMAIN_EVENT_WORKER_CONCURRENCY = 3;
/** The shortest idle poll pg-boss 12 allows (`pollingIntervalSeconds` >= 0.5). */
export const DOMAIN_EVENT_WORKER_POLLING_SECONDS = 0.5;

export const ON_DOMAIN_EVENT = 'domain-events:on';
export const DOMAIN_EVENT_SUBSCRIBER = 'domain-events:subscriber';
export const DOMAIN_EVENT_SKIPS_HISTORY = 'domain-events:skips-history';

/** Below the default 0: a subscriber queue takes live events first. */
export const HISTORY_EVENT_PRIORITY = -1;
