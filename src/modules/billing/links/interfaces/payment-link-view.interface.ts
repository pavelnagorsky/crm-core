import { PaymentLinkWithPayments } from '../../interfaces/payment-link-with-payments.interface.js';
import { PayPageState } from '../enums/pay-page-state.enum.js';

/** What whoever has opened a link sees. */
export interface PaymentLinkView {
  state: PayPageState;
  /** null: nothing is told about a link that does not work. */
  link: PaymentLinkWithPayments | null;
  businessName: string | null;
  isChecking: boolean;
}
