import { PaymentMethod } from '../../payments/enums/payment-method.enum.js';
import { CertificateDetailRow } from './certificate-detail-row.interface.js';
import { CertificateIssuerView } from './certificate-issuer-view.interface.js';
import { CertificateLocationView } from './certificate-location-view.interface.js';

/** The card of a certificate with everything read around it. */
export interface CertificateDetailView {
  row: CertificateDetailRow;
  /** The moment the card was read: «Истекает» is counted at it. */
  now: Date;
  publicUrl: string;
  /** The locations it is valid at now, all of them for a certificate valid everywhere. */
  locations: CertificateLocationView[];
  /** How the sale was paid. */
  paymentMethods: PaymentMethod[];
  issuer: CertificateIssuerView;
}
