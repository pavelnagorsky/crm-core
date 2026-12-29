export enum OnlineTransactionKind {
  PAYMENT = 'PAYMENT',
  REFUND = 'REFUND',
  /** The cardholder disputes a payment in their bank. */
  CHARGEBACK = 'CHARGEBACK',
}
