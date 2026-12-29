import { HttpStatus, Injectable } from '@nestjs/common';
import { AiFeature, Prisma } from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { AiPackQuoteCalculator } from '../../compute/ai-pack-quote.calculator.js';
import { PlanOfferResolver } from '../../compute/plan-offer.resolver.js';
import { AiPackChoice } from '../../interfaces/ai-pack-choice.interface.js';
import { AiPackQuote } from '../../interfaces/ai-pack-quote.interface.js';
import { BillingUsage } from '../../interfaces/billing-usage.interface.js';
import { PlanChoice } from '../../interfaces/plan-choice.interface.js';
import { PlanOffer } from '../../interfaces/plan-offer.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionAccessService } from '../../subscriptions/services/subscription-access.service.js';
import { BillingUsageService } from './billing-usage.service.js';

type Tx = Prisma.TransactionClient;

/** What a business may pay for now and for how much: the same for its owner and for a payment link. Refuses the rest. */
@Injectable()
export class PurchaseOfferService {
  constructor(
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly access: SubscriptionAccessService,
    private readonly usage: BillingUsageService,
    private readonly addons: AiAddonService,
    private readonly packs: AiPackService,
  ) {}

  async plan(
    subscription: SubscriptionWithPlan,
    { planCode, billingPeriod }: PlanChoice,
    usage: BillingUsage,
    tx: Tx,
    now: Date,
  ): Promise<PlanOffer> {
    this.assertNotSuspended(subscription);
    const settings = await this.settings.read(tx);
    const offer = PlanOfferResolver.offer(
      subscription,
      planCode,
      billingPeriod,
      await this.plans.findAll(tx),
      settings.defaultCountryCode,
      now,
    );
    const { view } = this.access.compose(
      { subscription, pendingPayment: null },
      settings,
      now,
    );
    // A blocked brand cannot remove staff, so it may pay and land over the limit (5.4).
    if (!view.isBlocked) this.usage.assertFits(offer.limits, usage);
    return offer;
  }

  async ai(
    subscription: SubscriptionWithPlan,
    choice: AiPackChoice,
    tx: Tx,
    now: Date,
  ): Promise<AiPackQuote> {
    this.assertNotSuspended(subscription);
    const terms = await this.addons.termsOf(
      subscription,
      AiFeature.CLIENT_BOOKING,
      tx,
      now,
    );
    if (terms.addon?.disabledAt)
      throw new AppException(ErrorCode.AI_OFF, HttpStatus.CONFLICT, {
        brandId: subscription.brandId,
      });
    return AiPackQuoteCalculator.quote(
      terms,
      await this.packs.findAll(tx),
      choice,
      now,
    );
  }

  /** Money does not lift a suspension. */
  assertNotSuspended({ suspendedAt }: SubscriptionWithPlan): void {
    if (suspendedAt)
      throw new AppException(
        ErrorCode.SUBSCRIPTION_SUSPENDED,
        HttpStatus.CONFLICT,
      );
  }
}
