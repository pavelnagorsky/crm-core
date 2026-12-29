import { PaymentLinkState } from '../../enums/payment-link-state.enum.js';
import { PaymentLinkWithPayments } from '../../interfaces/payment-link-with-payments.interface.js';

export interface AdminPaymentLink {
  link: PaymentLinkWithPayments;
  state: PaymentLinkState;
  /** null: it does not work any more. */
  url: string | null;
  brandName: string | null;
}
