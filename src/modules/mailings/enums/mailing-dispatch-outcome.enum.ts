/** What one mailing decision did. */
export enum MailingDispatchOutcome {
  QUEUED = 'QUEUED',
  SKIPPED = 'SKIPPED',
  /** The occasion was handled before, or the client is gone: nothing written. */
  NONE = 'NONE',
}
