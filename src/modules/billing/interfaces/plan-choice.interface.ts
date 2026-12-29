import { BillingPeriod } from '@prisma/client';

export interface PlanChoice {
  planCode: string;
  billingPeriod: BillingPeriod;
}
