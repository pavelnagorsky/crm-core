import { Injectable } from '@nestjs/common';
import {
  AiFeature,
  BillingPeriod,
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
import { AiAddonTermCalculator } from '../../compute/ai-addon-term.calculator.js';
import { AiPackOfferResolver } from '../../compute/ai-pack-offer.resolver.js';
import { EffectiveLimitsCalculator } from '../../compute/effective-limits.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { AiAddonTerms } from '../../interfaces/ai-addon-terms.interface.js';
import { SubscriptionPrice } from '../../interfaces/subscription-price.interface.js';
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

  /** The price of a pack for its next months; null: it is not sold by this period. */
  static packPrice(
    packs: Parameters<typeof AiPackOfferResolver.offers>[0],
    terms: AiAddonTerms,
    dialogs: number,
    billingPeriod: BillingPeriod,
  ): (SubscriptionPrice & { isOwn: boolean }) | null {
    const offer = AiPackOfferResolver.offers(packs, terms).find(
      (it) => it.dialogs === dialogs,
    );
    const amount =
      billingPeriod === BillingPeriod.YEAR ? offer?.year : offer?.month;
    return offer?.currency && amount
      ? {
          countryCode: terms.subscription.countryCode,
          currency: offer.currency,
          amount,
          isOwn: offer.isOwn,
        }
      : null;
  }

  private async plan(
    subscription: SubscriptionWithPlan,
    settings: BillingSettings,
    tx: Tx,
    now: Date,
  ): Promise<RenewalOffer | null> {
    const { plan, billingPeriod, paidUntil, accessEndsAt, timezone, brandId } =
      subscription;
    if (!plan || !billingPeriod || !paidUntil) return null;
    const graceEndsAt = SubscriptionStateCalculator.graceEndsAt(
      subscription,
      settings.graceDays,
    );
    const price = PricingCountryResolver.subscriptionPrice(
      subscription,
      plan,
      billingPeriod,
      await this.plans.findAll(tx),
      settings.defaultCountryCode,
      RenewalPlanner.firstChargeAt(accessEndsAt, timezone, now),
    );
    const problem = async (): Promise<RenewalProblem | null> => {
      if (subscription.suspendedAt || now >= graceEndsAt)
        return RenewalProblem.CLOSED;
      if (!isSold(plan) || !price) return RenewalProblem.NOT_SOLD;
      const fits = EffectiveLimitsCalculator.fits(
        EffectiveLimitsCalculator.onPlan(subscription, plan),
        await this.usage.usage(brandId),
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
      periodEnd: accessEndsAt,
      graceEndsAt,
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
    if (!last || !billingPeriod) return null;
    const graceEndsAt = AiAddonTermCalculator.graceEndsAt(terms)!;
    const price = RenewalOfferService.packPrice(
      await this.packs.findAll(tx),
      terms,
      last.dialogs,
      billingPeriod,
    );
    const problem = (): RenewalProblem | null => {
      if (subscription.suspendedAt || now >= graceEndsAt)
        return RenewalProblem.CLOSED;
      if (terms.addon?.disabledAt) return RenewalProblem.AI_OFF;
      return price ? null : RenewalProblem.NOT_SOLD;
    };
    return {
      purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
      planId: null,
      planName: null,
      addonDialogs: last.dialogs,
      billingPeriod,
      price,
      hasOwnPrice: !!price?.isOwn,
      periodEnd: last.endsAt,
      graceEndsAt,
      problem: problem(),
    };
  }
}

/** On sale, or agreed with this business and still served. */
const isSold = (plan: BillingPlan): boolean =>
  EffectiveLimitsCalculator.isSelfServe(plan) ||
  (plan.pricingMode === BillingPlanPricingMode.CUSTOM &&
    plan.status === BillingPlanStatus.ACTIVE);
