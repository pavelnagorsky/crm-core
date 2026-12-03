/** A certificate part of a payment as entered: the account and a canonical 2dp amount. */
export interface CertificatePaymentInput {
  accountId: string;
  amount: string;
}
