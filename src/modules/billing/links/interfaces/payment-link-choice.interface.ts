import { BillingPeriod, SubscriptionPaymentPurpose } from '@prisma/client';

/** What an administrator offers to pay for; which fields are there depends on the purpose. */
export interface PaymentLinkChoice {
  purpose: SubscriptionPaymentPurpose;
  planCode?: string;
  billingPeriod?: BillingPeriod;
  dialogs?: number;
  title?: string;
  /** Of a service of ours; the rest has its own price. */
  amount?: string;
}
