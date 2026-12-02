export enum SmsGatewaySendStatus {
  SENT = 'SENT',
  /** The service refused the message: nothing went out. */
  REJECTED = 'REJECTED',
  /** No clear answer: the message may have gone out, never retry. */
  UNKNOWN = 'UNKNOWN',
  /** The request did not reach the service or it asked to come back later: nothing went out, safe to retry. */
  RETRY = 'RETRY',
}
