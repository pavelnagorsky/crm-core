import { BillingPlanPricingMode } from '@prisma/client';

/** A feature of the AI that comes with the plan: so many requests a calendar month. */
export interface AiPlanFeatureTerms {
  kind: 'plan';
  /** Requests a brand that has never paid gets, in all. */
  trialLimit: number;
  /** Requests a month in a plan without its own number. */
  monthlyLimit: Record<BillingPlanPricingMode, number>;
  /** The number of the plan, and of a brand with its own one. */
  limitField: 'aiMonthlyRequests';
}
