import { AdminAiPaymentInput } from './admin-ai-payment-input.interface.js';
import { AdminPaymentInput } from './admin-payment-input.interface.js';

/** The fields of a payment recorded by hand that decide its period. */
export type PaymentPreviewInput =
  | Pick<AdminPaymentInput, 'plan' | 'billingPeriod' | 'paidAt'>
  | Pick<AdminAiPaymentInput, 'kind' | 'dialogs' | 'billingPeriod' | 'paidAt'>;
