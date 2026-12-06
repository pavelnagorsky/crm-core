export interface SmsJobContext {
  /** No retry is left: a network failure fails the message. */
  lastAttempt: boolean;
}
