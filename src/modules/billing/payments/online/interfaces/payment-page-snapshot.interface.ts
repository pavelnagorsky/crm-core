import { PaymentPageState } from '../enums/payment-page-state.enum.js';
import { OnlineTransaction } from './online-transaction.interface.js';

export interface PaymentPageSnapshot {
  state: PaymentPageState;
  /** Every one of the page; how many requests it takes is the business of the provider. */
  transactions: OnlineTransaction[];
}
