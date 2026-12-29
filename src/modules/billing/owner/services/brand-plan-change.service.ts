import { HttpStatus, Injectable } from '@nestjs/common';
import { BillingPeriod, SubscriptionPaymentPurpose } from '@prisma/client';
import { PaymentCloseReason } from '../../enums/payment-close-reason.enum.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { EffectiveLimitsCalculator } from '../../compute/effective-limits.calculator.js';
import { PlanConversionCalculator } from '../../compute/plan-conversion.calculator.js';
import { PlanOfferResolver } from '../../compute/plan-offer.resolver.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { CUSTOM_TERMS_RESET } from '../../constants/custom-terms-reset.js';
import { ChangePlanDto } from '../../dto/change-plan.dto.js';
import { PlanChangeRequestDto } from '../../dto/plan-change-request.dto.js';
import { BrandSubscriptionDetails } from '../../interfaces/brand-subscription-details.interface.js';
import { PlanChangeQuote } from '../../interfaces/plan-change-quote.interface.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { AutoRenewalService } from '../../renewals/services/auto-renewal.service.js';
import { RenewalQuoteService } from '../../renewals/services/renewal-quote.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { SubscriptionPlanService } from '../../subscriptions/services/subscription-plan.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { BrandQuoteContextService } from './brand-quote-context.service.js';
import { BrandSubscriptionQueryService } from './brand-subscription-query.service.js';

/** Owner plan change with a paid remainder, converted by daily prices (plan section 4.4). */
@Injectable()
export class BrandPlanChangeService {
  constructor(
    private readonly context: BrandQuoteContextService,
    private readonly subscriptions: SubscriptionService,
    private readonly subscriptionPlans: SubscriptionPlanService,
    private readonly requests: PaymentRequestService,
    private readonly plans: BillingPlanService,
    private readonly usage: BillingUsageService,
    private readonly query: BrandSubscriptionQueryService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly renewalQuotes: RenewalQuoteService,
    private readonly renewals: AutoRenewalService,
  ) {}

  async quote(
    brandId: string,
    dto: PlanChangeRequestDto,
    now = new Date(),
  ): Promise<PlanChangeQuote> {
    const { state, subscription, usage, plans } = await this.context.load(
      brandId,
      now,
    );
    const plan = PlanOfferResolver.changeTarget(
      subscription,
      dto.planCode,
      plans,
      now,
    );
    const paidUntilAfter = PlanConversionCalculator.convertedPaidUntil(
      subscription,
      plan,
      { ...subscription, ...CUSTOM_TERMS_RESET, planId: plan.id },
      plans,
      state.settings.defaultCountryCode,
      now,
    );
    if (!paidUntilAfter)
      throw new AppException(
        ErrorCode.BILLING_PLAN_PRICE_MISSING,
        HttpStatus.CONFLICT,
      );
    if (PlanConversionCalculator.isTooShort(subscription, paidUntilAfter, now))
      throw new AppException(
        ErrorCode.SUBSCRIPTION_NO_PAID_PERIOD,
        HttpStatus.CONFLICT,
      );
    const limits = EffectiveLimitsCalculator.onPlan(subscription, plan);
    const fits = EffectiveLimitsCalculator.fits(limits, usage);
    return {
      plan,
      billingPeriod: subscription.billingPeriod ?? BillingPeriod.MONTH,
      paidUntilBefore: subscription.paidUntil!,
      paidUntilAfter,
      limits,
      usage,
      fits,
      renewal: fits
        ? await this.renewalQuotes.afterPlanChange(
            subscription,
            plan,
            paidUntilAfter,
            now,
          )
        : null,
    };
  }

  async change(
    brandId: string,
    dto: ChangePlanDto,
    userId: string,
    ip: string,
    now = new Date(),
  ): Promise<BrandSubscriptionDetails> {
    const actor = BillingActors.owner(userId);
    await this.checks.beforeChange(
      brandId,
      SubscriptionPaymentPurpose.PLAN,
      actor,
    );
    const [usage, plans] = await Promise.all([
      this.usage.usage(brandId),
      this.plans.findAllCached(),
    ]);
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const plan = PlanOfferResolver.changeTarget(
        subscription,
        dto.planCode,
        plans,
        now,
      );
      this.usage.assertFits(
        EffectiveLimitsCalculator.onPlan(subscription, plan),
        usage,
      );
      await this.requests.cancelPending(
        subscription,
        SubscriptionPaymentPurpose.PLAN,
        actor,
        PaymentCloseReason.PlanChanged,
        tx,
      );
      await this.subscriptionPlans.changePlan(
        subscription,
        plan,
        actor,
        tx,
        now,
      );
      if (dto.renewal)
        await this.renewals.agree(
          (await this.subscriptions.findByBrand(brandId, tx))!,
          SubscriptionPaymentPurpose.PLAN,
          { ...dto.renewal, userId, ip },
          tx,
          now,
        );
    });
    return this.query.details(brandId, now);
  }
}
