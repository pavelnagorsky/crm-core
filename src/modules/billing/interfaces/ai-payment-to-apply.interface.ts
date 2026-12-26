import { AiPaymentTerms } from './ai-payment-terms.interface.js';
import { PaymentToApply } from './payment-to-apply.interface.js';

/** A payment for the AI about to become PAID, as PaymentToApply for the plan. */
export interface AiPaymentToApply {
  terms: AiPaymentTerms;
  persist: PaymentToApply['persist'];
}
