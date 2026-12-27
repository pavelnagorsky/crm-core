import { Injectable } from '@nestjs/common';
import { BillingPlanPrice } from '@prisma/client';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { EffectiveLimitsCalculator } from '../../compute/effective-limits.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { CreateBillingPlanDto } from '../../dto/create-billing-plan.dto.js';
import { UpdateBillingPlanDto } from '../../dto/update-billing-plan.dto.js';
import { AdminBillingPlan } from '../../interfaces/admin-billing-plan.interface.js';
import { BillingCountrySummary } from '../../interfaces/billing-country-summary.interface.js';
import { BillingPlanUpdateResult } from '../../interfaces/billing-plan-update-result.interface.js';
import { BillingPlanWithPrices } from '../../interfaces/billing-plan-with-prices.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { isPaying } from '../../rules/platform-money.rules.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionMoneyService } from '../../subscriptions/services/subscription-money.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';

/** Plans with their subscription counts and current prices (plan section 8.3). */
@Injectable()
export class AdminBillingPlansService {
  constructor(
    private readonly plans: BillingPlanService,
    private readonly subscriptions: SubscriptionService,
    private readonly settings: BillingSettingsService,
    private readonly usage: BillingUsageService,
    private readonly paid: SubscriptionMoneyService,
  ) {}

  async findAll(now = new Date()): Promise<AdminBillingPlan[]> {
    const plans = await this.plans.findAll();
    return this.withCounts(plans, now);
  }

  async create(
    dto: CreateBillingPlanDto,
    actorId: string,
  ): Promise<AdminBillingPlan> {
    return this.withCount(await this.plans.create(dto, actorId));
  }

  /** The answer tells how many subscriptions the new limits put over the limit. */
  async update(
    id: string,
    dto: UpdateBillingPlanDto,
    actorId: string,
  ): Promise<BillingPlanUpdateResult> {
    const plan = await this.plans.update(id, dto, actorId);
    const subscriptions = await this.subscriptions.findManyByPlan(id);
    const brandIds = subscriptions.map((s) => s.brandId);
    // Their cached state holds the limits of the plan.
    await this.subscriptions.invalidateMany(brandIds);
    const usage = await this.usage.usageByBrands(brandIds);
    const overLimitSubscriptions = subscriptions.filter((s) =>
      EffectiveLimitsCalculator.isOverLimit(
        EffectiveLimitsCalculator.compute({ ...s, plan }),
        usage.get(s.brandId)!,
      ),
    ).length;
    return {
      ...(await this.withCount(plan)),
      overLimitSubscriptions,
    };
  }

  async archive(id: string, actorId: string): Promise<AdminBillingPlan> {
    return this.withCount(await this.plans.archive(id, actorId));
  }

  async restore(id: string, actorId: string): Promise<AdminBillingPlan> {
    return this.withCount(await this.plans.restore(id, actorId));
  }

  /** Countries with prices or subscriptions, and the default country. */
  async countries(now = new Date()): Promise<BillingCountrySummary[]> {
    const [plans, subscriptions, settings] = await Promise.all([
      this.plans.findAll(),
      this.subscriptions.countByCountry(),
      this.settings.get(),
    ]);
    const codes = new Set([
      settings.defaultCountryCode,
      ...plans.flatMap((plan) => plan.prices.map((price) => price.countryCode)),
      ...subscriptions.keys(),
    ]);
    return [...codes].sort().map((countryCode) => ({
      countryCode,
      currency: PricingCountryResolver.currency(plans, countryCode),
      plansWithPrices: plans.filter(
        (plan) =>
          PricingCountryResolver.periodPrices(plan, countryCode, now) !== null,
      ).length,
      subscriptions: subscriptions.get(countryCode) ?? 0,
    }));
  }

  private adminPlan(
    plan: BillingPlanWithPrices,
    counts: Pick<AdminBillingPlan, 'subscriptions' | 'payingCount'>,
    now: Date,
  ): AdminBillingPlan {
    const countries = [
      ...new Set(plan.prices.map((p) => p.countryCode)),
    ].sort();
    return {
      plan,
      ...counts,
      currentPrices: countries.flatMap((countryCode) => {
        const prices = PricingCountryResolver.periodPrices(
          plan,
          countryCode,
          now,
        );
        return [prices?.MONTH, prices?.YEAR].filter(
          (p): p is BillingPlanPrice => !!p,
        );
      }),
      upcomingPrices: PricingCountryResolver.upcoming(plan.prices, now),
    };
  }

  private async withCount(
    plan: BillingPlanWithPrices,
  ): Promise<AdminBillingPlan> {
    const [result] = await this.withCounts([plan], new Date());
    return result;
  }

  private async withCounts(
    plans: BillingPlanWithPrices[],
    now: Date,
  ): Promise<AdminBillingPlan[]> {
    const [subscriptions, paying] = await Promise.all([
      this.subscriptions.countByPlan(),
      this.payingByPlan(now),
    ]);
    return plans.map((plan) =>
      this.adminPlan(
        plan,
        {
          subscriptions: subscriptions.get(plan.id) ?? 0,
          payingCount: paying.get(plan.id) ?? 0,
        },
        now,
      ),
    );
  }

  private async payingByPlan(now: Date): Promise<Map<string, number>> {
    const subscriptions = await this.subscriptions.findMany({
      brand: ACTIVE_BRAND_WHERE,
      planId: { not: null },
      paidUntil: { gt: now },
    });
    const paidUntil = await this.paid.paidUntil(subscriptions);
    const counts = new Map<string, number>();
    for (const { brandId, planId } of subscriptions)
      if (isPaying(paidUntil.get(brandId) ?? null, now))
        counts.set(planId!, (counts.get(planId!) ?? 0) + 1);
    return counts;
  }
}
