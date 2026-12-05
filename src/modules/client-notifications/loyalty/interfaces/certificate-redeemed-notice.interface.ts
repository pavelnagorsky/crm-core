/** The «оплачено сертификатом» notice: a payment at a location spent the certificate. */
export interface CertificateRedeemedNotice {
  accountId: string;
  /** What the payment took, decimal with two digits: `15.00`. */
  amount: string;
  /** The location of the payment: the notice goes from it. */
  locationId: string;
}
