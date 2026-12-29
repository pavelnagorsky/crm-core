import { Injectable } from '@nestjs/common';
import {
  AiFeature,
  BillingPlan,
  BillingPlanPricingMode,
  BillingPlanStatus,
  BillingSettings,
  Prisma,
  RenewalProblem,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { AiPackOfferResolver } from '../../compute/ai-pack-offer.resolver.js';
import { EffectiveLimitsCalculator } from '../../compute/effective-limits.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { RenewalTermCalculator } from '../../compute/renewal-term.calculator.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { RenewalPlanner } from '../compute/renewal.planner.js';
import { RenewalOffer } from '../interfaces/renewal-offer.interface.js';

type Tx = Prisma.TransactionClient;

/** What a business would buy next, for how much and what is in the way. */
@Injectable()
export class RenewalOfferService {
  constructor(
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly usage: BillingUsageService,
    private readonly addons: AiAddonService,
    private readonly packs: AiPackService,
  ) {}

  /** Null: nothing has been paid yet. */
  async current(
    subscription: SubscriptionWithPlan,
    purpose: SubscriptionPaymentPurpose,
    tx: Tx,
    now: Date,
  ): Promise<RenewalOffer | null> {
    return purpose === SubscriptionPaymentPurpose.PLAN
      ? this.plan(subscription, await this.settings.read(tx), tx, now)
      : this.ai(subscription, tx, now);
  }

  private async plan(
    subscription: SubscriptionWithPlan,
    settings: BillingSettings,
    tx: Tx,
    now: Date,
  ): Promise<RenewalOffer | null> {
    const { plan, billingPeriod, timezone, brandId } = subscription;
    const term = RenewalTermCalculator.plan(
      subscription,
      settings.graceDays,
      now,
    );
    if (!plan || !billingPeriod || !term) return null;
    const price = PricingCountryResolver.subscriptionPrice(
      subscription,
      plan,
      billingPeriod,
      await this.plans.findAll(tx),
      settings.defaultCountryCode,
      RenewalPlanner.firstChargeAt(term.periodEnd, timezone, now),
    );
    const problem = async (): Promise<RenewalProblem | null> => {
      if (term.problem) return term.problem;
      if (!isSold(plan) || !price) return RenewalProblem.NOT_SOLD;
      const fits = EffectiveLimitsCalculator.fits(
        EffectiveLimitsCalculator.onPlan(subscription, plan),
        await this.usage.usage(brandId, tx),
      );
      return fits ? null : RenewalProblem.OVER_LIMIT;
    };
    return {
      purpose: SubscriptionPaymentPurpose.PLAN,
      planId: plan.id,
      planName: plan.name,
      addonDialogs: null,
      billingPeriod,
      price,
      hasOwnPrice: plan.pricingMode === BillingPlanPricingMode.CUSTOM,
      ...term,
      problem: await problem(),
    };
  }

  private async ai(
    subscription: SubscriptionWithPlan,
    tx: Tx,
    now: Date,
  ): Promise<RenewalOffer | null> {
    const terms = await this.addons.termsOf(
      subscription,
      AiFeature.CLIENT_BOOKING,
      tx,
      now,
    );
    const last = terms.months.at(-1);
    // A month given for free goes on with what was paid before it.
    const billingPeriod = terms.months.findLast(
      ({ payment }) => payment?.billingPeriod,
    )?.payment?.billingPeriod;
    const term = RenewalTermCalculator.ai(terms, now);
    if (!last || !billingPeriod || !term) return null;
    const price = AiPackOfferResolver.priceOf(
      await this.packs.findAll(tx),
      terms,
      last.dialogs,
      billingPeriod,
    );
    return {
      purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
      planId: null,
      planName: null,
      addonDialogs: last.dialogs,
      billingPeriod,
      price,
      hasOwnPrice: !!price?.isOwn,
      ...term,
      problem: term.problem ?? (price ? null : RenewalProblem.NOT_SOLD),
    };
  }
}

/** On sale, or agreed with this business and still served. */
const isSold = (plan: BillingPlan): boolean =>
  EffectiveLimitsCalculator.isSelfServe(plan) ||
  (plan.pricingMode === BillingPlanPricingMode.CUSTOM &&
    plan.status === BillingPlanStatus.ACTIVE);
