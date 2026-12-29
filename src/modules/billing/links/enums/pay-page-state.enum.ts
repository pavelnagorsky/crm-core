export enum PayPageState {
  READY = 'READY',
  PAID = 'PAID',
  /** The money has come and a person decides about it. */
  HELD = 'HELD',
  /** Unknown, expired, switched off or offers what is not sold any more: the page does not say which. */
  UNAVAILABLE = 'UNAVAILABLE',
}
