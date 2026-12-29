import { PaymentLinkWithPayments } from '../../interfaces/payment-link-with-payments.interface.js';
import { PaymentLinkTerm } from './payment-link-term.interface.js';
import { PayPageState } from '../enums/pay-page-state.enum.js';

/** What whoever has opened a link sees. */
export interface PaymentLinkView {
  state: PayPageState;
  /** null: nothing is told about a link that does not work. */
  link: PaymentLinkWithPayments | null;
  businessName: string | null;
  /** The days it buys today or, when paid, has bought; null: it has no term, or nothing is counted now. */
  period: PaymentLinkTerm | null;
  /** The zone of the business: its days are shown in it. */
  timezone: string | null;
  isChecking: boolean;
}
