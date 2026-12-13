import { SubscriptionPayment } from '@prisma/client';
import { BillingPeriodResult } from './billing-period-result.interface.js';
import { PaymentTerms } from './payment-terms.interface.js';

/**
 * A payment about to become PAID. `persist` writes its row PAID with the period it bought in
 * one statement: the database requires both together (SubscriptionPayment_paid_check).
 */
export interface PaymentToApply {
  terms: PaymentTerms;
  persist: (
    period: Pick<BillingPeriodResult, 'periodStart' | 'periodEnd'>,
  ) => Promise<SubscriptionPayment>;
}
