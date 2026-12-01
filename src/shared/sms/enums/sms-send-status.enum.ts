export enum SmsSendStatus {
  SENT = 'SENT',
  /** No clear answer: the message may have gone out. */
  UNKNOWN = 'UNKNOWN',
  /** The message did not go out. */
  REJECTED = 'REJECTED',
}
