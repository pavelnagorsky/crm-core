import { BillingPeriod } from '@prisma/client';

/** What a payment buys, known before its row is written. */
export interface PaymentTerms {
  planId: string;
  billingPeriod: BillingPeriod;
  paidAt: Date;
}
