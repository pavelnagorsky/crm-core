import { CertificatePart } from './certificate-part.interface.js';
import { PaymentPart } from './payment-part.interface.js';

/** Records of a payment to write: one per certificate, then the money parts. */
export interface PaymentPartsPlan {
  certificates: CertificatePart[];
  /** Cash and card of the remainder; empty when certificates cover everything or money is not tracked. */
  money: PaymentPart[];
}
