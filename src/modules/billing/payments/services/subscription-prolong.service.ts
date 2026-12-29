import { BadRequestException, HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingPeriod,
  BillingPlan,
  SubscriptionPayment,
  SubscriptionPaymentMethod,
  SubscriptionPaymentProvider,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { requireTransaction } from '../../../../shared/database/transactions/transaction-context.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AccessDatesCalculator } from '../../compute/access-dates.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { SubscriptionStateCalculator } from '../../compute/subscription-state.calculator.js';
import { AccessLength } from '../../interfaces/access-length.interface.js';
import { ComplimentaryLength } from '../../interfaces/complimentary-length.type.js';
import { PaymentTerms } from '../../interfaces/payment-terms.interface.js';
import { ProlongInput } from '../../interfaces/prolong-input.interface.js';
import { ProlongResult } from '../../interfaces/prolong-result.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionPeriodService } from '../../subscriptions/services/subscription-period.service.js';
import { SubscriptionTermsService } from '../../subscriptions/services/subscription-terms.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { PaymentApplicationService } from './payment-application.service.js';

/**
 * «Продлить доступ» without a payment. Until something is paid or given it is the trial that gets longer, afterwards free
 * days follow the paid period: `paidUntil` decides, because a trial moved under it would not move the access.
 */
@Injectable()
export class SubscriptionProlongService {
  constructor(
    private readonly db: DatabaseService,
    private readonly subscriptions: SubscriptionService,
    private readonly terms: SubscriptionTermsService,
    private readonly periods: SubscriptionPeriodService,
    private readonly application: PaymentApplicationService,
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
  ) {}

  prolong(
    brandId: string,
    input: ProlongInput,
    now = new Date(),
  ): Promise<ProlongResult> {
    return this.subscriptions.withLock(brandId, async (subscription) => {
      if (
        subscription.accessEndsAt.getTime() !==
        input.knownAccessEndsAt.getTime()
      )
        throw new AppException(
          ErrorCode.SUBSCRIPTION_CHANGED,
          HttpStatus.CONFLICT,
        );
      const length = lengthOf(input, subscription.timezone);
      if (!subscription.paidUntil) {
        const { accessEndsAt } = await this.terms.extendTrial(
          subscription,
          length,
          input,
          now,
        );
        return resultOf(subscription, true, accessEndsAt);
      }
      const { periodEnd } = await this.giveDays(
        subscription,
        length,
        input,
        now,
      );
      return resultOf(
        subscription,
        false,
        AccessDatesCalculator.accessEndsAt(
          subscription.trialEndsAt,
          periodEnd!,
        ),
      );
    });
  }

  /** The new end for the window: the same dates as of `prolong`, nothing is written. */
  async preview(
    brandId: string,
    input: AccessLength,
    now = new Date(),
  ): Promise<ProlongResult> {
    const subscription = await this.subscriptions.findByBrandOrThrow(brandId);
    const length = lengthOf(input, subscription.timezone);
    if (!subscription.paidUntil)
      return resultOf(
        subscription,
        true,
        this.terms.extendedTrialEnd(subscription, length, now),
      );
    const { period } = await this.periods.project(
      subscription,
      termsOf(subscription, now),
      now,
      length,
    );
    return resultOf(
      subscription,
      false,
      AccessDatesCalculator.accessEndsAt(
        subscription.trialEndsAt,
        period.periodEnd,
      ),
    );
  }

  /** A COMPLIMENTARY payment of 0, event PERIOD_EXTENDED. */
  private async giveDays(
    subscription: SubscriptionWithPlan,
    length: ComplimentaryLength,
    { reason, actor }: ProlongInput,
    now: Date,
  ): Promise<SubscriptionPayment> {
    requireTransaction();
    const [settings, plans] = await Promise.all([
      this.settings.read(),
      this.plans.findAllCached(),
    ]);
    const countryCode = PricingCountryResolver.pricingCountry(
      plans,
      subscription.countryCode,
      settings.defaultCountryCode,
      now,
    );
    const plan = planOf(subscription);
    const terms = termsOf(subscription, now);
    return this.application.apply(
      subscription,
      {
        terms,
        persist: (period) =>
          this.db.subscriptionPayment.create({
            data: {
              ...period,
              subscriptionId: subscription.id,
              brandId: subscription.brandId,
              planId: plan.id,
              planName: plan.name,
              billingPeriod: terms.billingPeriod,
              countryCode,
              currency:
                subscription.customCurrency ??
                PricingCountryResolver.currency(plans, countryCode),
              amount: MoneyUtils.decimal(0),
              provider: SubscriptionPaymentProvider.COMPLIMENTARY,
              status: SubscriptionPaymentStatus.PAID,
              method: SubscriptionPaymentMethod.NONE,
              adminNote: reason,
              paidAt: now,
              confirmedAt: now,
              confirmedById: actor.id,
              createdById: actor.id,
              createdByRole: actor.role,
            },
          }),
      },
      actor,
      now,
      length,
    );
  }
}

function lengthOf(
  { days, until }: AccessLength,
  timezone: string,
): ComplimentaryLength {
  if ((days === undefined) === (until === undefined))
    throw new BadRequestException('Pass exactly one of days and until');
  return days !== undefined
    ? { days }
    : { until: TimeUtils.zonedDateStart(until!, timezone) };
}

/** Whoever has a paid period has a plan. */
function planOf({ plan }: SubscriptionWithPlan): BillingPlan {
  if (!plan)
    throw new AppException(
      ErrorCode.SUBSCRIPTION_PLAN_REQUIRED,
      HttpStatus.CONFLICT,
    );
  return plan;
}

function termsOf(subscription: SubscriptionWithPlan, now: Date): PaymentTerms {
  return {
    planId: planOf(subscription).id,
    billingPeriod: subscription.billingPeriod ?? BillingPeriod.MONTH,
    paidAt: now,
  };
}

function resultOf(
  { timezone }: SubscriptionWithPlan,
  isTrial: boolean,
  accessEndsAt: Date,
): ProlongResult {
  return {
    isTrial,
    accessEndsAt,
    lastAccessDate: SubscriptionStateCalculator.lastDayBefore(
      accessEndsAt,
      timezone,
    ),
  };
}
