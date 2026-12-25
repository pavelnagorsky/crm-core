import { AiFeature, BillingPlanPricingMode } from '@prisma/client';

export const AI_TRIAL_PERIOD = 'trial';

interface AiFeatureTerms {
  /** Requests a brand that has never paid gets, in all. */
  trialLimit: number;
  /** Requests a month in a plan without its own number. */
  monthlyLimit: Record<BillingPlanPricingMode, number>;
  /** The number of the plan, and of a brand with its own one. */
  limitField: 'aiMonthlyRequests';
}

/** What every feature of the AI gives by the plan. */
export const AI_FEATURES: Record<AiFeature, AiFeatureTerms> = {
  [AiFeature.TEAM_ASSISTANT]: {
    trialLimit: 100,
    monthlyLimit: {
      [BillingPlanPricingMode.STANDARD]: 300,
      [BillingPlanPricingMode.CUSTOM]: 3_000,
    },
    limitField: 'aiMonthlyRequests',
  },
};
