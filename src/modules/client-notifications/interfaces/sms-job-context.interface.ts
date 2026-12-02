export interface SmsJobContext {
  /** Null for a message sent without the queue (the test SMS). */
  jobId: string | null;
  /** No retry is left: a network failure fails the message. */
  lastAttempt: boolean;
}
