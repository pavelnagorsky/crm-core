import {
  BillingPeriod,
  BillingPlan,
  Prisma,
  Subscription,
} from '@prisma/client';
import { BillingPlanWithPrices } from '../interfaces/billing-plan-with-prices.interface.js';
import { SubscriptionWithPlan } from '../interfaces/subscription-with-plan.interface.js';
import { BillingPeriodCalculator } from './billing-period.calculator.js';
import { PricingCountryResolver } from './pricing-country.resolver.js';

type ConvertedSubscription = Pick<
  Subscription,
  'timezone' | 'trialEndsAt' | 'paidUntil'
>;

/** Pure rule of plan section 4.4: the paid remainder becomes days of the new plan. */
export class PlanConversionCalculator {
  private constructor() {}

  /** Start of the paid remainder; the rest of the trial is never converted. */
  static paidFrom(subscription: ConvertedSubscription, now: Date): Date {
    return subscription.trialEndsAt > now ? subscription.trialEndsAt : now;
  }

  static hasPaidRemainder(
    subscription: ConvertedSubscription,
    now: Date,
  ): boolean {
    return (
      subscription.paidUntil !== null &&
      subscription.paidUntil >
        PlanConversionCalculator.paidFrom(subscription, now)
    );
  }

  /**
   * newPaidUntil = paidFrom + remaining × oldPrice / newPrice, rounded down to the local
   * midnight, so changing there and back never adds a day. Less than a day of the new plan
   * leaves nothing after paidFrom. Both prices are for the same billing period, so the
   * period length cancels out.
   */
  static convert(
    subscription: ConvertedSubscription,
    oldPrice: Prisma.Decimal,
    newPrice: Prisma.Decimal,
    now: Date,
  ): Date {
    const paidFrom = PlanConversionCalculator.paidFrom(subscription, now);
    const paidUntil = subscription.paidUntil;
    if (!paidUntil || paidUntil <= paidFrom || newPrice.lte(0))
      throw new RangeError('No paid remainder to convert');

    const remainingMs = new Prisma.Decimal(
      paidUntil.getTime() - paidFrom.getTime(),
    );
    const convertedMs = remainingMs.mul(oldPrice).div(newPrice).round();
    return BillingPeriodCalculator.dayStart(
      new Date(paidFrom.getTime() + convertedMs.toNumber()),
      subscription.timezone,
    );
  }

  /**
   * The remainder in days of the new plan, by the billing period both plans have a price for:
   * the one after the change first. `newTerms` are the subscription terms after the change
   * (custom prices of the new plan). Null when there is no such period or the currencies differ.
   */
  static convertedPaidUntil(
    subscription: SubscriptionWithPlan,
    newPlan: BillingPlan,
    newTerms: Subscription,
    plans: readonly BillingPlanWithPrices[],
    defaultCountryCode: string,
    now: Date,
  ): Date | null {
    const oldPlan = subscription.plan;
    if (!oldPlan) return null;
    const preferred = newTerms.billingPeriod ?? BillingPeriod.MONTH;
    const other =
      preferred === BillingPeriod.MONTH
        ? BillingPeriod.YEAR
        : BillingPeriod.MONTH;
    for (const period of [preferred, other]) {
      const price = (terms: Subscription, plan: BillingPlan) =>
        PricingCountryResolver.subscriptionPrice(
          terms,
          plan,
          period,
          plans,
          defaultCountryCode,
          now,
        );
      const oldPrice = price(subscription, oldPlan);
      const newPrice = price(newTerms, newPlan);
      if (
        oldPrice &&
        newPrice?.amount.gt(0) &&
        oldPrice.currency === newPrice.currency
      )
        return PlanConversionCalculator.convert(
          subscription,
          oldPrice.amount,
          newPrice.amount,
          now,
        );
    }
    return null;
  }

  /** The remainder is worth less than a day of the new plan. */
  static isTooShort(
    subscription: ConvertedSubscription,
    convertedPaidUntil: Date,
    now: Date,
  ): boolean {
    return (
      convertedPaidUntil <= PlanConversionCalculator.paidFrom(subscription, now)
    );
  }
}
