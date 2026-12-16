export enum LocationGeocodeResult {
  /** Coordinates (or their absence) were saved for the current address. */
  DONE = 'DONE',
  /** Nothing to do: no such location, up to date, no key, or the address changed meanwhile. */
  SKIPPED = 'SKIPPED',
  /** The service refused the key (401/403): the same call fails again, so it is not retried. */
  REJECTED = 'REJECTED',
  /** The service answered 429: the caller waits and tries again. */
  RATE_LIMITED = 'RATE_LIMITED',
}
