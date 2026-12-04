/** How often the relay looks for events to hand to the subscriber queues. */
export const DOMAIN_EVENT_RELAY_INTERVAL_MS = 1_000;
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

export const DOMAIN_EVENT_WORKER_CONCURRENCY = 3;

export const ON_DOMAIN_EVENT = 'domain-events:on';
export const DOMAIN_EVENT_SUBSCRIBER = 'domain-events:subscriber';
