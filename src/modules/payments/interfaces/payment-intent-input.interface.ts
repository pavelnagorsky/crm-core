import { CertificatePaymentInput } from './certificate-payment-input.interface.js';
import { PaymentSplit } from './payment-split.interface.js';

/**
 * A payment as it enters a request hash: the split, the certificates, the explicit local date
 * and expectations.
 */
export interface PaymentIntentInput extends PaymentSplit {
  certificates?: CertificatePaymentInput[] | null;
  /** Whole bonuses, at least 1. */
  bonus?: number | null;
  occurredAt?: string | null;
  expectedAmount?: string | null;
  expectNoPayment?: boolean | null;
}
