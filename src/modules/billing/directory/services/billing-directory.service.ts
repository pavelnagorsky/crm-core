import { Injectable } from '@nestjs/common';
import {
  AiFeature,
  BillingPeriod,
  BillingSettings,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { DEFAULT_ADMIN_TIMEZONE } from '../../../notifications/constants/email-admin.constants.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { PaymentReference } from '../../compute/payment-reference.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { BillingPlanWithPrices } from '../../interfaces/billing-plan-with-prices.interface.js';
import { BrandSubscriptionState } from '../../interfaces/brand-subscription-state.interface.js';
import { BusinessIncome } from '../../interfaces/business-income.interface.js';
import { ExpiringSubscription } from '../../interfaces/expiring-subscription.interface.js';
import { FoundPayment } from '../../interfaces/found-payment.interface.js';
import { OpenPayment } from '../../interfaces/open-payment.interface.js';
import { PageWindow } from '../../interfaces/page-window.interface.js';
import { PaymentWithMoney } from '../../interfaces/payment-with-money.interface.js';
import { PlanIncome } from '../../interfaces/plan-income.interface.js';
import { PlatformMoney } from '../../interfaces/platform-money.interface.js';
import { ReceivedMonthTotal } from '../../interfaces/received-month-total.interface.js';
import { ReceivedScope } from '../../interfaces/received-scope.interface.js';
import { SubscriptionPrice } from '../../interfaces/subscription-price.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { TroubledPayment } from '../../interfaces/troubled-payment.interface.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import {
  aiMonthlyIncome,
  isOnGiftedDays,
  isPaying,
  monthlyIncome,
  totalIncome,
} from '../../rules/platform-money.rules.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionMoneyService } from '../../subscriptions/services/subscription-money.service.js';
import { SubscriptionNoticeService } from '../../subscriptions/services/subscription-notice.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { SubscriptionAssessmentService } from '../../usage/services/subscription-assessment.service.js';

/**
 * Subscriptions and money for the platform admin. The number of queries of a call does not depend on the number of
 * businesses. What it leaves out by itself are deleted businesses; test ones it does not know, the caller names them.
 */
@Injectable()
export class BillingDirectoryService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly paid: SubscriptionMoneyService,
    private readonly payments: SubscriptionPaymentService,
    private readonly assessment: SubscriptionAssessmentService,
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly addons: AiAddonService,
    private readonly packs: AiPackService,
    private readonly notices: SubscriptionNoticeService,
    private readonly renewals: RenewalConsentService,
  ) {}

  /** By brand id; a business without a subscription has no entry. Deleted businesses are included when asked for. */
  async stateByBrands(
    brandIds: string[],
    now = new Date(),
  ): Promise<Map<string, BrandSubscriptionState>> {
    if (!brandIds.length) return new Map();
    const [subscriptions, settings] = await Promise.all([
      this.subscriptions.findMany({ brandId: { in: brandIds } }),
      this.settings.get(),
    ]);
    const [paidUntil, pending, assessed, renewed] = await Promise.all([
      this.paid.paidUntil(subscriptions),
      this.payments.findPending(brandIds),
      this.assessment.assess(subscriptions, settings, now),
      this.renewals.findExpected(
        brandIds,
        SubscriptionPaymentPurpose.PLAN,
        now,
      ),
    ]);
    return new Map(
      subscriptions.map((subscription) => {
        const { brandId, plan } = subscription;
        const { view, ...facts } = assessed.get(brandId)!;
        const moneyPaidUntil = paidUntil.get(brandId) ?? null;
        return [
          brandId,
          {
            brandId,
            subscriptionId: subscription.id,
            state: view.state,
            isBlocked: view.isBlocked,
            plan: plan && {
              id: plan.id,
              code: plan.code,
              name: plan.name,
              pricingMode: plan.pricingMode,
            },
            billingPeriod: subscription.billingPeriod,
            countryCode: subscription.countryCode,
            timezone: subscription.timezone,
            trialEndsAt: subscription.trialEndsAt,
            accessEndsAt: subscription.accessEndsAt,
            lastAccessDate: view.lastAccessDate!,
            graceEndsAt: view.graceEndsAt!,
            daysLeft: view.daysLeft,
            isRenewalExpected: renewed.has(brandId),
            paidUntil: subscription.paidUntil,
            moneyPaidUntil,
            isPaying: isPaying(moneyPaidUntil, now),
            isOnGiftedDays: isOnGiftedDays(
              { paidUntil: subscription.paidUntil, moneyPaidUntil },
              now,
            ),
            suspendedAt: subscription.suspendedAt,
            suspendReason: subscription.suspendReason,
            customPlanRequestedAt: subscription.customPlanRequestedAt,
            customPlanRequestComment: subscription.customPlanRequestComment,
            pendingPayments: pending.filter(
              (payment) => payment.brandId === brandId,
            ),
            ...facts,
            createdAt: subscription.createdAt,
          },
        ];
      }),
    );
  }

  /** What came in the period `[from, to)` and what the businesses pay regularly today. */
  async money(
    from: Date,
    to: Date,
    exceptBrandIds: string[] = [],
    now = new Date(),
  ): Promise<PlatformMoney> {
    const [received, { plans, ai }] = await Promise.all([
      this.payments.receivedTotals(from, to, exceptBrandIds),
      this.income(exceptBrandIds, now),
    ]);
    return {
      received,
      planIncome: totalIncome(plans),
      aiIncome: totalIncome(ai),
      payingCount: plans.length,
    };
  }

  /** The regular income today business by business: everyone who pays for a plan and everyone who pays for the AI. */
  async income(
    exceptBrandIds: string[] = [],
    now = new Date(),
  ): Promise<{ plans: PlanIncome[]; ai: BusinessIncome[] }> {
    const [subscriptions, settings, plans, packs] = await Promise.all([
      this.subscriptions.findMany({
        brand: ACTIVE_BRAND_WHERE,
        brandId: { notIn: exceptBrandIds },
      }),
      this.settings.get(),
      this.plans.findAllCached(),
      this.packs.findAll(),
    ]);
    const [paying, paidAi] = await Promise.all([
      this.payingAmong(subscriptions, now),
      this.addons.findPaid(subscriptions, AiFeature.CLIENT_BOOKING, now),
    ]);
    return {
      plans: paying.flatMap((subscription) => {
        const { brandId, plan, billingPeriod } = subscription;
        // Paid with money means a plan and its period.
        if (!plan || !billingPeriod) return [];
        const price = priceOf(subscription, plans, settings, now);
        return [
          {
            brandId,
            planId: plan.id,
            planName: plan.name,
            billingPeriod,
            monthly: price && monthlyIncome(price, billingPeriod),
          },
        ];
      }),
      ai: paidAi.map((terms) => ({
        brandId: terms.month.brandId,
        billingPeriod: terms.month.payment.billingPeriod ?? BillingPeriod.MONTH,
        monthly: aiMonthlyIncome(terms, packs),
      })),
    };
  }

  /** «Получено» by calendar month, by currency and purpose. */
  receivedByMonth(scope: ReceivedScope): Promise<ReceivedMonthTotal[]> {
    return this.payments.receivedByMonth(scope);
  }

  /** The payments behind `receivedByMonth`. */
  receivedPage(
    scope: ReceivedScope,
    month: string | undefined,
    window: Required<PageWindow>,
  ): Promise<PaginatedResult<PaymentWithMoney>> {
    return this.payments.receivedPage(scope, month, window);
  }

  /** By brand id: how many times it paid for a month of the plan since it last paid for a year. */
  monthlyPaymentCounts(brandIds: string[]): Promise<Map<string, number>> {
    return this.payments.monthlyPaymentCounts(brandIds);
  }

  /** Requests that wait for the money, and expired ones with no newer request and no payment after them. */
  openPayments(): Promise<OpenPayment[]> {
    return this.payments.findUnsettled();
  }

  /** Payments whose money or refund an administrator has to look at. */
  troubledPayments(): Promise<TroubledPayment[]> {
    return this.payments.findTroubled();
  }

  /** By the whole number, «KL-000123» or «123»; any other text finds nothing. */
  async findPaymentsByNumber(
    text: string,
    take: number,
  ): Promise<FoundPayment[]> {
    const number = PaymentReference.parse(text);
    return number === null ? [] : this.payments.findManyByNumber(number, take);
  }

  /** Businesses whose access ends within the next `days`, the soonest first. */
  async expiring(
    days: number,
    now = new Date(),
  ): Promise<ExpiringSubscription[]> {
    const [subscriptions, settings, plans] = await Promise.all([
      this.subscriptions.findMany({
        brand: ACTIVE_BRAND_WHERE,
        accessEndsAt: {
          gt: now,
          lte: TimeUtils.addDaysInTz(now, days, DEFAULT_ADMIN_TIMEZONE),
        },
      }),
      this.settings.get(),
      this.plans.findAllCached(),
    ]);
    const [paidUntil, renewals] = await Promise.all([
      this.paid.paidUntil(subscriptions),
      this.renewals.findExpected(
        subscriptions.map(({ brandId }) => brandId),
        SubscriptionPaymentPurpose.PLAN,
        now,
      ),
    ]);
    subscriptions.sort(
      (a, b) => a.accessEndsAt.getTime() - b.accessEndsAt.getTime(),
    );
    return subscriptions.map((subscription) => {
      const { plan } = subscription;
      const view = SubscriptionStateCalculator.view(
        subscription,
        settings,
        now,
      );
      const moneyPaidUntil = paidUntil.get(subscription.brandId) ?? null;
      const paying = isPaying(moneyPaidUntil, now);
      const price = paying ? priceOf(subscription, plans, settings, now) : null;
      return {
        brandId: subscription.brandId,
        state: view.state,
        plan: plan && { id: plan.id, code: plan.code, name: plan.name },
        billingPeriod: subscription.billingPeriod,
        accessEndsAt: subscription.accessEndsAt,
        lastAccessDate: view.lastAccessDate!,
        daysLeft: view.daysLeft,
        isPaying: paying,
        hasPaid: moneyPaidUntil !== null,
        isRenewalExpected: renewals.has(subscription.brandId),
        expected: price && { currency: price.currency, amount: price.amount },
      };
    });
  }

  /** By brand id: when the owner was last reminded about the present end of access. */
  endNoticesSentAt(brandIds: string[]): Promise<Map<string, Date>> {
    return this.notices.lastAboutPresentEnd(brandIds);
  }

  /** «Платят» at a moment, today or before: the businesses that existed then. */
  async payingBrandIds(at = new Date()): Promise<string[]> {
    const subscriptions = await this.subscriptions.findMany({
      createdAt: { lte: at },
      brand: { OR: [ACTIVE_BRAND_WHERE, { deletedAt: { gt: at } }] },
    });
    const paidUntil = await this.paid.paidUntil(subscriptions, at);
    return subscriptions
      .map(({ brandId }) => brandId)
      .filter((brandId) => isPaying(paidUntil.get(brandId) ?? null, at));
  }

  private async payingAmong(
    subscriptions: SubscriptionWithPlan[],
    now: Date,
  ): Promise<SubscriptionWithPlan[]> {
    const paidUntil = await this.paid.paidUntil(subscriptions);
    return subscriptions.filter(({ brandId }) =>
      isPaying(paidUntil.get(brandId) ?? null, now),
    );
  }
}

/** The price of the subscription today, not of its last payment: the plan may have changed since. */
function priceOf(
  subscription: SubscriptionWithPlan,
  plans: BillingPlanWithPrices[],
  settings: BillingSettings,
  now: Date,
): SubscriptionPrice | null {
  const { plan, billingPeriod } = subscription;
  return plan && billingPeriod
    ? PricingCountryResolver.subscriptionPrice(
        subscription,
        plan,
        billingPeriod,
        plans,
        settings.defaultCountryCode,
        now,
      )
    : null;
}
