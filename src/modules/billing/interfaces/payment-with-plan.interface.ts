import { BillingPlan, SubscriptionPayment } from '@prisma/client';

export interface PaymentWithPlan extends SubscriptionPayment {
  plan: Pick<BillingPlan, 'pricingMode'> | null;
}
