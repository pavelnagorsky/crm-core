/** A payment spent a certificate: the payload of `LOYALTY_CERTIFICATE_REDEEMED_EVENT`. */
export interface CertificateRedeemedEvent {
  accountId: string;
  /** What this payment took from the certificate, decimal with two digits: `15.00`. */
  amount: string;
  /** The location of the payment: the notice goes from it. */
  locationId: string;
  /** The payment operation, for the log line. */
  paymentOperationId: string;
}
