import { Prisma } from '@prisma/client';
import { CertificatePart } from './certificate-part.interface.js';
import { PaymentPart } from './payment-part.interface.js';

/** Records of a payment to write: one per certificate, the bonuses, then the money parts. */
export interface PaymentPartsPlan {
  certificates: CertificatePart[];
  /** Whole bonuses from the client's bonus account; null without them. */
  bonus: Prisma.Decimal | null;
  /** Cash and card of the remainder; empty when the request has no method (the remainder stays unmarked). */
  money: PaymentPart[];
}
