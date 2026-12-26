import { BillingPeriod } from '@prisma/client';

/** What an owner asks for. */
export interface AiPackChoice {
  dialogs: number;
  billingPeriod: BillingPeriod;
}
