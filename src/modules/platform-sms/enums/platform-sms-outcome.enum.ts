/** The tabs of the journal. */
export enum PlatformSmsOutcome {
  /** Handed over to the service, delivered or not known yet. */
  SENT = 'SENT',
  /** The client did not get it. */
  FAILED = 'FAILED',
}
