import { PaymentLinkTerms } from './payment-link-terms.type.js';
import { AdminPaymentLink } from './admin-payment-link.interface.js';

export interface PaymentLinkPreview {
  terms: PaymentLinkTerms;
  expiresAt: Date;
  canPayOnline: boolean;
  /** Works now for the same purpose; a new one switches it off. */
  active: AdminPaymentLink | null;
}
