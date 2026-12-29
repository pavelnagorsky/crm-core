export enum PaymentPageState {
  /** Somebody may still pay on it. */
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
  /** The provider did not answer. */
  UNKNOWN = 'UNKNOWN',
}
