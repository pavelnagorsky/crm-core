import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingPeriod,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { EffectiveLimitsCalculator } from '../../compute/effective-limits.calculator.js';
import { PaymentProjectionCalculator } from '../../compute/payment-projection.calculator.js';
import { PlanOfferResolver } from '../../compute/plan-offer.resolver.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { CreateSubscriptionPaymentDto } from '../../dto/create-subscription-payment.dto.js';
import { PaymentQuoteRequestDto } from '../../dto/payment-quote-request.dto.js';
import { PaymentQuote } from '../../interfaces/payment-quote.interface.js';
import { PlanOffer } from '../../interfaces/plan-offer.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { RenewalAgreement } from '../../payments/renewals/interfaces/renewal-agreement.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { RenewalWish } from '../../renewals/interfaces/renewal-wish.interface.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { PaymentWithNextAction } from '../../interfaces/payment-with-next-action.interface.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AutoRenewalService } from '../../renewals/services/auto-renewal.service.js';
import { RenewalQuoteService } from '../../renewals/services/renewal-quote.service.js';
import { PurchaseOfferService } from '../../usage/services/purchase-offer.service.js';
import { BillingUsageService } from '../../usage/services/billing-usage.service.js';
import { BrandQuoteContextService } from './brand-quote-context.service.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { BrandPaymentStartService } from './brand-payment-start.service.js';

/** The owner pays for the plan: what a payment buys, the payment itself, a change of mind. */
@Injectable()
export class BrandPaymentRequestService {
  constructor(
    private readonly context: BrandQuoteContextService,
    private readonly subscriptions: SubscriptionService,
    private readonly requests: PaymentRequestService,
    private readonly offers: PurchaseOfferService,
    private readonly usage: BillingUsageService,
    private readonly payments: SubscriptionPaymentService,
    private readonly starts: BrandPaymentStartService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly renewalQuotes: RenewalQuoteService,
    private readonly renewals: AutoRenewalService,
    private readonly plans: BillingPlanService,
    private readonly settings: BillingSettingsService,
  ) {}

  /** What a payment made today buys (plan sections 4.2, 4.3). */
  async quote(
    brandId: string,
    dto: PaymentQuoteRequestDto,
    now = new Date(),
  ): Promise<PaymentQuote> {
    const { state, subscription, usage, plans } = await this.context.load(
      brandId,
      now,
    );
    const offer = PlanOfferResolver.offer(
      subscription,
      dto.planCode,
      dto.billingPeriod,
      plans,
      state.settings.defaultCountryCode,
      now,
    );
    const { period, convertedPaidUntil } = PaymentProjectionCalculator.project(
      subscription,
      { plan: offer.plan, billingPeriod: dto.billingPeriod, paidAt: now },
      plans,
      state.settings,
      now,
    );
    const fits = EffectiveLimitsCalculator.fits(offer.limits, usage);
    return {
      plan: offer.plan,
      billingPeriod: dto.billingPeriod,
      price: offer.price,
      periodStart: period.periodStart,
      periodEnd: period.periodEnd,
      converted: convertedPaidUntil && {
        paidUntilBefore: subscription.paidUntil!,
        paidUntilAfter: convertedPaidUntil,
      },
      limits: offer.limits,
      usage,
      fits,
      allowed: fits || state.view.isBlocked,
      canPayOnline: this.starts.canPayOnline(offer.price),
      renewal: fits
        ? await this.renewalQuotes.afterPlanPayment(
            subscription,
            offer.plan,
            dto.billingPeriod,
            period.periodEnd,
            now,
          )
        : null,
      stopsRenewal: await this.renewalQuotes.isStoppedBy(
        subscription,
        SubscriptionPaymentPurpose.PLAN,
        {
          planId: offer.plan.id,
          addonDialogs: null,
          billingPeriod: dto.billingPeriod,
        },
      ),
    };
  }

  async request(
    brandId: string,
    dto: CreateSubscriptionPaymentDto,
    userId: string,
    ip: string,
    now = new Date(),
  ): Promise<PaymentWithNextAction> {
    const actor = BillingActors.owner(userId);
    await this.checks.beforeChange(
      brandId,
      SubscriptionPaymentPurpose.PLAN,
      actor,
    );
    const usage = await this.usage.usage(brandId);
    const payment = await this.subscriptions.withLock(
      brandId,
      async (subscription, tx) => {
        const offer = await this.offers.plan(subscription, dto, usage, tx, now);
        // The owner pays what the screen showed or sees a new sum.
        if (!offer.price.amount.eq(dto.expectedAmount))
          throw new AppException(
            ErrorCode.PAYMENT_QUOTE_CHANGED,
            HttpStatus.CONFLICT,
          );
        const provider = this.starts.provider(dto.way, offer.price);
        return this.requests.create(
          subscription,
          {
            plan: offer.plan,
            billingPeriod: dto.billingPeriod,
            price: offer.price,
            comment: dto.comment ?? null,
            actor,
            provider,
            renewal:
              dto.renewal &&
              (await this.agreement(
                subscription,
                offer,
                dto.billingPeriod,
                { ...dto.renewal, userId, ip },
                provider && EffectiveLimitsCalculator.fits(offer.limits, usage),
                tx,
                now,
              )),
          },
          tx,
          now,
        );
      },
    );
    return this.starts.start(payment, userId);
  }

  private async agreement(
    subscription: SubscriptionWithPlan,
    { plan }: PlanOffer,
    billingPeriod: BillingPeriod,
    wish: RenewalWish,
    isPossible: boolean | null,
    tx: Prisma.TransactionClient,
    now: Date,
  ): Promise<RenewalAgreement> {
    const { period } = PaymentProjectionCalculator.project(
      subscription,
      { plan, billingPeriod, paidAt: now },
      await this.plans.findAll(tx),
      await this.settings.read(tx),
      now,
    );
    const quote = isPossible
      ? await this.renewalQuotes.afterPlanPayment(
          subscription,
          plan,
          billingPeriod,
          period.periodEnd,
          now,
          tx,
        )
      : null;
    return this.renewals.agreement(subscription, wish, quote, tx);
  }

  async cancel(
    brandId: string,
    paymentId: string,
    userId: string,
  ): Promise<SubscriptionPayment> {
    const actor = BillingActors.owner(userId);
    await this.checks.beforeClosing(
      await this.payments.findForBrand(brandId, paymentId),
      actor,
    );
    return this.requests.cancel(paymentId, actor, { brandId });
  }
}
