/** Values of an SMS about a certificate, already formatted: see SMS_CERTIFICATE_TEXT_VARIABLES. */
export interface CertificateSmsValues {
  /** `40 BYN`: the face value or the sum of the payment. */
  amount: string;
  /** `15 BYN`. */
  balance: string;
  /** `ДД.ММ.ГГГГ`. */
  validUntil: string;
  /** `K7M-4QX2`. */
  code: string;
  /** The full link to the public page of the certificate. */
  link: string;
}
