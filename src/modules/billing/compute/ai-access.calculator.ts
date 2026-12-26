import { BillingPlan, Subscription } from '@prisma/client';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { AI_FEATURES, AI_TRIAL_PERIOD } from '../constants/ai-features.js';
import { AiAccess } from '../interfaces/ai-access.interface.js';
import { PlanAiFeature } from '../interfaces/plan-ai-feature.type.js';

type AiPlan = Pick<BillingPlan, 'aiMonthlyRequests' | 'pricingMode'>;
type AiSubscription = Pick<
  Subscription,
  | 'paidUntil'
  | 'trialStartedAt'
  | 'trialEndsAt'
  | 'aiMonthlyRequests'
  | 'timezone'
> & { plan: AiPlan | null };

/** A feature of the AI that is part of the plan: so many requests a month, and one small allowance before the first payment. */
export class AiAccessCalculator {
  private constructor() {}

  static compute(
    feature: PlanAiFeature,
    subscription: AiSubscription | null,
    isBlocked: boolean,
    now: Date,
  ): AiAccess {
    if (!subscription || isBlocked) return { on: false };
    const { trialLimit, limitField } = AI_FEATURES[feature];
    const own = subscription[limitField];
    if (own === 0) return { on: false };
    if (own === null && !subscription.paidUntil)
      return {
        on: true,
        // A second brand of the same person starts without a trial, or new brands would give requests without end.
        limit:
          subscription.trialEndsAt > subscription.trialStartedAt
            ? trialLimit
            : 0,
        isOwnLimit: false,
        hasPaid: false,
        period: AI_TRIAL_PERIOD,
        renewsOn: null,
      };
    const today = TimeUtils.zonedDateStr(now, subscription.timezone);
    return {
      on: true,
      limit: own ?? AiAccessCalculator.planLimit(feature, subscription.plan),
      isOwnLimit: own !== null,
      hasPaid: subscription.paidUntil !== null,
      period: today.slice(0, 7),
      renewsOn: firstOfNextMonth(today),
    };
  }

  /** A month of the plan. */
  static planLimit(feature: PlanAiFeature, plan: AiPlan | null): number {
    const { limitField, monthlyLimit } = AI_FEATURES[feature];
    return plan?.[limitField] ?? monthlyLimit[plan?.pricingMode ?? 'STANDARD'];
  }
}

function firstOfNextMonth(day: string): string {
  const [year, month] = day.split('-').map(Number);
  return new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
}
