import { Injectable } from '@nestjs/common';
import {
  BillingPeriod,
  PaymentLink,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { PaymentProjectionCalculator } from '../../compute/payment-projection.calculator.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { BillingUsage } from '../../interfaces/billing-usage.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { OnlineProviders } from '../../payments/online/services/online-providers.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { PurchaseOfferService } from '../../usage/services/purchase-offer.service.js';
import { PaymentLinkTermsMapper } from '../compute/payment-link-terms.mapper.js';
import { PaymentLinkChoice } from '../interfaces/payment-link-choice.interface.js';
import { PaymentLinkOffer } from '../interfaces/payment-link-offer.type.js';
import { PaymentLinkTerm } from '../interfaces/payment-link-term.interface.js';
import { linkNotActive } from '../rules/link-not-active.js';

type Tx = Prisma.TransactionClient;

/** What a link sells: counted when it is made and again when somebody pays by it. */
@Injectable()
export class PaymentLinkOfferService {
  constructor(
    private readonly offers: PurchaseOfferService,
    private readonly plans: BillingPlanService,
    private readonly settings: BillingSettingsService,
    private readonly providers: OnlineProviders,
    private readonly requests: PaymentRequestService,
  ) {}

  async offer(
    subscription: SubscriptionWithPlan,
    choice: PaymentLinkChoice,
    usage: BillingUsage,
    tx: Tx,
    now: Date,
  ): Promise<PaymentLinkOffer> {
    const { purpose } = choice;
    switch (purpose) {
      case SubscriptionPaymentPurpose.PLAN: {
        const billingPeriod = choice.billingPeriod!;
        const { plan, price } = await this.offers.plan(
          subscription,
          { planCode: choice.planCode!, billingPeriod },
          usage,
          tx,
          now,
        );
        return { purpose, plan, billingPeriod, price };
      }
      case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING: {
        const quote = await this.offers.ai(
          subscription,
          { dialogs: choice.dialogs!, billingPeriod: choice.billingPeriod! },
          tx,
          now,
        );
        return { purpose, quote, price: quote.price };
      }
      case SubscriptionPaymentPurpose.OTHER: {
        this.offers.assertNotSuspended(subscription);
        const [plans, { defaultCountryCode }] = await Promise.all([
          this.plans.findAll(tx),
          this.settings.read(tx),
        ]);
        const countryCode = PricingCountryResolver.pricingCountry(
          plans,
          subscription.countryCode,
          defaultCountryCode,
          now,
        );
        return {
          purpose,
          title: choice.title!,
          price: {
            countryCode,
            currency: PricingCountryResolver.currency(plans, countryCode),
            amount: MoneyUtils.decimal(choice.amount!),
          },
        };
      }
    }
  }

  /**
   * PAYMENT_LINK_NOT_ACTIVE when what the link promised is not sold today or costs another sum. Whoever pays is not told
   * why: it is about the business.
   */
  async ofLink(
    link: PaymentLink,
    subscription: SubscriptionWithPlan,
    usage: BillingUsage,
    tx: Tx,
    now: Date,
  ): Promise<PaymentLinkOffer> {
    const plan = (await this.plans.findAll(tx)).find(
      ({ id }) => id === link.planId,
    );
    if (link.planId && !plan) throw linkNotActive();
    try {
      const offer = await this.offer(
        subscription,
        {
          purpose: link.purpose,
          planCode: plan?.code,
          // A bigger pack has no period of its own: any gives the same quote.
          billingPeriod: link.billingPeriod ?? BillingPeriod.MONTH,
          dialogs: link.addonDialogs ?? undefined,
          title: link.title ?? undefined,
          amount: MoneyUtils.format(link.amount),
        },
        usage,
        tx,
        now,
      );
      if (PaymentLinkTermsMapper.isSame(link, offer)) return offer;
    } catch (error) {
      if (!(error instanceof AppException)) throw error;
    }
    throw linkNotActive();
  }

  /** The days a payment made today buys; null: a service of ours has no term. */
  async termOf(
    offer: PaymentLinkOffer,
    subscription: SubscriptionWithPlan,
    now: Date,
  ): Promise<PaymentLinkTerm | null> {
    switch (offer.purpose) {
      case SubscriptionPaymentPurpose.PLAN: {
        const [plans, settings] = await Promise.all([
          this.plans.findAll(),
          this.settings.read(),
        ]);
        const { plan, billingPeriod } = offer;
        return PaymentProjectionCalculator.project(
          subscription,
          { plan, billingPeriod, paidAt: now },
          plans,
          settings,
          now,
        ).period;
      }
      case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
        return offer.quote;
      case SubscriptionPaymentPurpose.OTHER:
        return null;
    }
  }

  /** Whoever pays is not known to us: the payment belongs to the link. */
  request(
    subscription: SubscriptionWithPlan,
    offer: PaymentLinkOffer,
    linkId: string,
    tx: Tx,
    now: Date,
  ): Promise<SubscriptionPayment> {
    const input = {
      actor: BillingActors.payer(),
      provider: this.providers.forSaleOrThrow(offer.price),
      linkId,
    };
    switch (offer.purpose) {
      case SubscriptionPaymentPurpose.PLAN: {
        const { plan, billingPeriod, price } = offer;
        return this.requests.create(
          subscription,
          { plan, billingPeriod, price, comment: null, ...input },
          tx,
          now,
        );
      }
      case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING:
        return this.requests.createForAi(
          subscription,
          { quote: offer.quote, ...input },
          tx,
          now,
        );
      case SubscriptionPaymentPurpose.OTHER: {
        const { title, price } = offer;
        return this.requests.createForService(
          subscription,
          { title, price, ...input },
          tx,
          now,
        );
      }
    }
  }
}
