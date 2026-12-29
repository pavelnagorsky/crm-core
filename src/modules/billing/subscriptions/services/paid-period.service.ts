import { Injectable } from '@nestjs/common';
import {
  BillingPeriod,
  PaymentSource,
  Prisma,
  Subscription,
  SubscriptionPayment,
} from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaidSpanCalculator } from '../../compute/paid-span.calculator.js';
import { PlanConversionCalculator } from '../../compute/plan-conversion.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { BillingPeriodResult } from '../../interfaces/billing-period-result.interface.js';
import { PaidSpan } from '../../interfaces/paid-span.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Which payment has paid for which days of the plan. Owns SubscriptionPeriod; every write goes under the lock of the
 * subscription, next to the change of its `paidUntil`.
 */
@Injectable()
export class PaidPeriodService {
  constructor(
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
  ) {}

  /** The days a payment has just bought; `subscription` is the one after it. */
  async append(
    subscription: Subscription,
    payment: SubscriptionPayment,
    { periodStart, periodEnd }: BillingPeriodResult,
    tx: Tx,
  ): Promise<void> {
    await tx.subscriptionPeriod.create({
      data: {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        monthlyPrice: await this.monthlyPrice(subscription, payment, tx),
        startsAt: periodStart,
        endsAt: periodEnd,
      },
    });
  }

  /** Every span of the subscription, in order. */
  findAll(subscriptionId: string, tx: Tx): Promise<PaidSpan[]> {
    return tx.subscriptionPeriod.findMany({
      where: { subscriptionId },
      orderBy: { startsAt: 'asc' },
    });
  }

  /** The spans after a refund, all of them. */
  async rewrite(
    subscriptionId: string,
    spans: readonly PaidSpan[],
    tx: Tx,
  ): Promise<void> {
    await this.replace({ subscriptionId }, subscriptionId, spans, tx);
  }

  /** The paid remainder has become days of another plan: `before` and `after` are the subscription around it. */
  async convert(
    before: Subscription,
    after: Subscription,
    paidUntil: Date,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const from = PlanConversionCalculator.paidFrom(before, now);
    const spans = await tx.subscriptionPeriod.findMany({
      where: { subscriptionId: before.id, endsAt: { gt: from } },
      orderBy: { startsAt: 'asc' },
    });
    const converted = PaidSpanCalculator.convert(spans, {
      from,
      paidUntil,
      monthlyPrice: await this.priceOfMonth(after, tx, now),
      timezone: before.timezone,
    });
    await this.replace(
      { subscriptionId: before.id, endsAt: { gt: from } },
      before.id,
      converted,
      tx,
    );
  }

  private async replace(
    where: Prisma.SubscriptionPeriodWhereInput,
    subscriptionId: string,
    spans: readonly PaidSpan[],
    tx: Tx,
  ): Promise<void> {
    await tx.subscriptionPeriod.deleteMany({ where });
    await tx.subscriptionPeriod.createMany({
      data: spans.map(({ paymentId, monthlyPrice, startsAt, endsAt }) => ({
        subscriptionId,
        paymentId,
        monthlyPrice,
        startsAt,
        endsAt,
      })),
    });
  }

  /** The started months of a paid year are counted by the price of a month, not by a twelfth of the year. */
  private async monthlyPrice(
    subscription: Subscription,
    { source, billingPeriod, amount, paidAt }: SubscriptionPayment,
    tx: Tx,
  ): Promise<Prisma.Decimal | null> {
    if (source === PaymentSource.GIFT) return null;
    if (billingPeriod !== BillingPeriod.YEAR) return amount;
    return (
      (await this.priceOfMonth(subscription, tx, paidAt ?? new Date())) ??
      MoneyUtils.quantize(amount.div(12))
    );
  }

  private async priceOfMonth(
    subscription: Subscription,
    tx: Tx,
    at: Date,
  ): Promise<Prisma.Decimal | null> {
    const [settings, plans] = await Promise.all([
      this.settings.read(tx),
      this.plans.findAllCached(),
    ]);
    const plan = plans.find(({ id }) => id === subscription.planId);
    return plan
      ? (PricingCountryResolver.subscriptionPrice(
          subscription,
          plan,
          BillingPeriod.MONTH,
          plans,
          settings.defaultCountryCode,
          at,
        )?.amount ?? null)
      : null;
  }
}
