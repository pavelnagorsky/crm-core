import { Prisma } from '@prisma/client';
import { CertificatePart } from './certificate-part.interface.js';
import { PaymentExpectations } from './payment-expectations.interface.js';
import { PaymentSplit } from './payment-split.interface.js';

/**
 * The payment as the person entered it, with an explicit date already in UTC and what they
 * saw when paying in one click.
 */
export interface PaymentRequest extends PaymentSplit, PaymentExpectations {
  /** Distinct accounts, in the request order; empty without certificates. */
  certificates: CertificatePart[];
  /** Whole bonuses to pay from the bonus account of the order client; null without them. */
  bonus: Prisma.Decimal | null;
  occurredAt: Date | null;
}
