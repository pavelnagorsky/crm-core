import { Injectable } from '@nestjs/common';
import { BillingPlan, BillingSettings } from '@prisma/client';
import { EffectiveLimitsCalculator } from '../../compute/effective-limits.calculator.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { SubscriptionAssessment } from '../../interfaces/subscription-assessment.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionAccessService } from '../../subscriptions/services/subscription-access.service.js';
import { BillingUsageService } from './billing-usage.service.js';

/** What the dates, the plan and the usage say about many subscriptions at once. */
@Injectable()
export class SubscriptionAssessmentService {
  constructor(
    private readonly access: SubscriptionAccessService,
    private readonly usage: BillingUsageService,
  ) {}

  /** State, limits, usage and the two limit flags of each subscription, by brand id. */
  async assess(
    subscriptions: SubscriptionWithPlan[],
    settings: BillingSettings,
    now: Date,
  ): Promise<Map<string, SubscriptionAssessment>> {
    const countries = [...new Set(subscriptions.map((s) => s.countryCode))];
    const [usage, plansByCountry] = await Promise.all([
      this.usage.usageByBrands(subscriptions.map((s) => s.brandId)),
      Promise.all(
        countries.map((code) => this.access.selfServePlans(code, now)),
      ),
    ]);
    const selfServe = new Map<string, BillingPlan[]>(
      countries.map((code, i) => [code, plansByCountry[i]]),
    );
    return new Map(
      subscriptions.map((subscription) => {
        const view = SubscriptionStateCalculator.view(
          subscription,
          settings,
          now,
        );
        const limits = this.access.limits(
          { subscription, pendingPayment: null },
          settings,
          view,
        );
        const brandUsage = usage.get(subscription.brandId)!;
        return [
          subscription.brandId,
          {
            view,
            limits,
            usage: brandUsage,
            overLimit: EffectiveLimitsCalculator.isOverLimit(
              limits,
              brandUsage,
            ),
            needsCustomPlan: EffectiveLimitsCalculator.needsCustomPlan(
              subscription.plan,
              selfServe.get(subscription.countryCode)!,
              brandUsage,
            ),
          },
        ];
      }),
    );
  }
}
