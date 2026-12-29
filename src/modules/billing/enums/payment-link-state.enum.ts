export enum PaymentLinkState {
  ACTIVE = 'ACTIVE',
  PAID = 'PAID',
  /** The money has come and bought nothing: a person decides. */
  HELD = 'HELD',
  EXPIRED = 'EXPIRED',
  REVOKED = 'REVOKED',
}
