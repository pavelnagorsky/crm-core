import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingPlan,
  BillingPlanPricingMode,
  Prisma,
  Subscription,
  SubscriptionEventType,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AccessDatesCalculator } from '../../compute/access-dates.calculator.js';
import { PlanConversionCalculator } from '../../compute/plan-conversion.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { CUSTOM_TERMS_RESET } from '../../constants/custom-terms-reset.js';
import { GRACE_EXTENSION_RESET } from '../../constants/grace-extension-reset.js';
import { AssignPlanInput } from '../../interfaces/assign-plan-input.interface.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { PlanChangeData } from '../../interfaces/plan-change-data.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { PaidPeriodService } from './paid-period.service.js';
import { SubscriptionEventService } from './subscription-event.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Plan and custom terms of a subscription (plan section 4.4). The caller has locked
 * the row and canceled the open request when the plan changes.
 */
@Injectable()
export class SubscriptionPlanService {
  constructor(
    private readonly events: SubscriptionEventService,
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly paid: PaidPeriodService,
  ) {}

  /** Owner plan change: the paid remainder becomes days of the new plan. */
  async changePlan(
    subscription: SubscriptionWithPlan,
    newPlan: BillingPlan,
    actor: BillingActor,
    tx: Tx,
    now = new Date(),
  ): Promise<Subscription> {
    if (
      !subscription.plan ||
      !PlanConversionCalculator.hasPaidRemainder(subscription, now)
    )
      throw new AppException(
        ErrorCode.SUBSCRIPTION_NO_PAID_PERIOD,
        HttpStatus.CONFLICT,
      );
    const terms = { ...CUSTOM_TERMS_RESET, planId: newPlan.id };
    const paidUntil = await this.convertedPaidUntil(
      subscription,
      newPlan,
      { ...subscription, ...terms },
      tx,
      now,
    );
    return this.write(subscription, { ...terms, paidUntil }, actor, tx, now, {
      planIdBefore: subscription.planId,
      planId: newPlan.id,
      planCode: newPlan.code,
    });
  }

  /**
   * Admin assignment of a plan and custom terms (PUT .../plan). An omitted term keeps its value
   * on the same plan and is empty on another one.
   */
  async assignPlan(
    subscription: SubscriptionWithPlan,
    input: AssignPlanInput,
    actor: BillingActor,
    tx: Tx,
    now = new Date(),
  ): Promise<Subscription> {
    const planChanges = subscription.planId !== input.plan.id;
    const current = planChanges ? CUSTOM_TERMS_RESET : subscription;
    const terms = {
      planId: input.plan.id,
      billingPeriod: input.billingPeriod ?? subscription.billingPeriod,
      customStaffLimit: keep(input.customStaffLimit, current.customStaffLimit),
      customLocationLimit: keep(
        input.customLocationLimit,
        current.customLocationLimit,
      ),
      customCurrency: keep(
        input.customCurrency?.toUpperCase(),
        current.customCurrency,
      ),
      customMonthlyPrice: keep(
        input.customMonthlyPrice,
        current.customMonthlyPrice,
      ),
      customYearlyPrice: keep(
        input.customYearlyPrice,
        current.customYearlyPrice,
      ),
    };
    if (
      !terms.customCurrency &&
      (terms.customMonthlyPrice || terms.customYearlyPrice)
    )
      terms.customCurrency = await this.pricingCurrency(subscription, tx, now);
    const paidUntil =
      input.convertRemaining &&
      planChanges &&
      subscription.plan &&
      PlanConversionCalculator.hasPaidRemainder(subscription, now)
        ? await this.convertedPaidUntil(
            subscription,
            input.plan,
            { ...subscription, ...terms },
            tx,
            now,
          )
        : null;
    // A CUSTOM plan answers the owner request for «Сеть».
    const closeRequest =
      input.plan.pricingMode === BillingPlanPricingMode.CUSTOM
        ? { customPlanRequestedAt: null, customPlanRequestComment: null }
        : {};
    return this.write(
      subscription,
      { ...terms, ...closeRequest, paidUntil },
      actor,
      tx,
      now,
      {
        planIdBefore: subscription.planId,
        planCode: input.plan.code,
        ...terms,
        reason: input.reason,
      },
      planChanges
        ? SubscriptionEventType.PLAN_CHANGED
        : SubscriptionEventType.CUSTOM_TERMS_CHANGED,
    );
  }

  /** Own prices without a currency are in the currency the brand pays in. */
  private async pricingCurrency(
    { countryCode }: Subscription,
    tx: Tx,
    now: Date,
  ): Promise<string> {
    const [settings, plans] = await Promise.all([
      this.settings.read(tx),
      this.plans.findAllCached(),
    ]);
    return PricingCountryResolver.currency(
      plans,
      PricingCountryResolver.pricingCountry(
        plans,
        countryCode,
        settings.defaultCountryCode,
        now,
      ),
    );
  }

  /** paidUntil of the remainder in days of the new plan; both prices must exist. */
  private async convertedPaidUntil(
    subscription: SubscriptionWithPlan,
    newPlan: BillingPlan,
    newTerms: Subscription,
    tx: Tx,
    now: Date,
  ): Promise<Date> {
    const settings = await this.settings.read(tx);
    const paidUntil = PlanConversionCalculator.convertedPaidUntil(
      subscription,
      newPlan,
      newTerms,
      await this.plans.findAllCached(),
      settings.defaultCountryCode,
      now,
    );
    if (!paidUntil)
      throw new AppException(
        ErrorCode.BILLING_PLAN_PRICE_MISSING,
        HttpStatus.CONFLICT,
      );
    if (PlanConversionCalculator.isTooShort(subscription, paidUntil, now))
      throw new AppException(
        ErrorCode.SUBSCRIPTION_NO_PAID_PERIOD,
        HttpStatus.CONFLICT,
      );
    return paidUntil;
  }

  private async write(
    subscription: Subscription,
    data: PlanChangeData,
    actor: BillingActor,
    tx: Tx,
    now: Date,
    payload: Record<string, unknown>,
    type: SubscriptionEventType = SubscriptionEventType.PLAN_CHANGED,
  ): Promise<Subscription> {
    const { paidUntil, ...terms } = data;
    const dates = paidUntil
      ? {
          ...AccessDatesCalculator.paidThrough(subscription, paidUntil),
          ...GRACE_EXTENSION_RESET,
        }
      : {};
    const updated = await tx.subscription.update({
      where: { id: subscription.id },
      data: { ...terms, ...dates },
    });
    if (paidUntil)
      await this.paid.convert(subscription, updated, paidUntil, tx, now);
    await this.events.record(
      subscription,
      type,
      actor,
      {
        ...payload,
        paidUntilBefore: subscription.paidUntil,
        paidUntilAfter: updated.paidUntil,
      },
      tx,
    );
    return updated;
  }
}

/** An omitted field keeps its value; null clears it. */
function keep<T>(value: T | undefined, current: T): T {
  return value === undefined ? current : value;
}
