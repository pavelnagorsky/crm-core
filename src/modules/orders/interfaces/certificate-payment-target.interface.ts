import { CertificateEligibleBase } from '../../payments/interfaces/certificate-eligible-base.interface.js';

/** What a certificate may pay in an order or a visit and whose it is (lookup before a payment). */
export interface CertificatePaymentTarget {
  base: CertificateEligibleBase;
  /** Client of the order or of the booking; null for an anonymous one. */
  clientId: string | null;
}
