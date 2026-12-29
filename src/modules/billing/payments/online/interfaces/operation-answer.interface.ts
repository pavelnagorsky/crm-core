import { PaymentPageSnapshot } from './payment-page-snapshot.interface.js';

/** What a provider says about an operation now. */
export interface OperationAnswer extends PaymentPageSnapshot {
  /** False: the provider has named a transaction and does not show it yet, or it is not known whose it is. */
  complete: boolean;
}
