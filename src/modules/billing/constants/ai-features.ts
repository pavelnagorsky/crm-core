import { AiFeature, BillingPlanPricingMode } from '@prisma/client';
import { AiFeatureTerms } from '../interfaces/ai-feature-terms.type.js';

/** The allowance of a trial in AiAllowanceUse. */
export const AI_TRIAL_PERIOD = 'trial';

/** What every feature of the AI gives and what opens it: the plan or a payment of its own. */
export const AI_FEATURES = {
  [AiFeature.TEAM_ASSISTANT]: {
    kind: 'plan',
    trialLimit: 100,
    monthlyLimit: {
      [BillingPlanPricingMode.STANDARD]: 300,
      [BillingPlanPricingMode.CUSTOM]: 3_000,
    },
    limitField: 'aiMonthlyRequests',
  },
  [AiFeature.CLIENT_BOOKING]: {
    kind: 'paid',
    trialDays: 14,
    trialLimit: 50,
    purpose: 'AI_CLIENT_BOOKING',
  },
} as const satisfies Record<AiFeature, AiFeatureTerms>;
