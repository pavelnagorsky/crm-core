import { Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  AiFeature,
  BillingPeriod,
  BillingPlan,
  Prisma,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { AiPackOfferResolver } from '../../compute/ai-pack-offer.resolver.js';
import { PricingCountryResolver } from '../../compute/pricing-country.resolver.js';
import { AiPackQuote } from '../../interfaces/ai-pack-quote.interface.js';
import { SubscriptionPrice } from '../../interfaces/subscription-price.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { OnlineProviders } from '../../payments/online/services/online-providers.service.js';
import {
  type BoughtTerms,
  isSameTerms,
} from '../../payments/renewals/rules/same-terms.rules.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { BillingPlanService } from '../../plans/services/billing-plan.service.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { RenewalPlanner } from '../compute/renewal.planner.js';
import { RenewalQuote } from '../interfaces/renewal-quote.interface.js';

type Tx = Prisma.TransactionClient;

/** The next charge after a purchase that has not been made yet. Null: only a payment without auto-renewal is offered. */
@Injectable()
export class RenewalQuoteService {
  constructor(
    private readonly db: DatabaseService,
    private readonly settings: BillingSettingsService,
    private readonly plans: BillingPlanService,
    private readonly addons: AiAddonService,
    private readonly packs: AiPackService,
    private readonly consents: RenewalConsentService,
    private readonly providers: OnlineProviders,
  ) {}

  /** The plan is paid until `periodEnd` then. */
  async afterPlanPayment(
    subscription: SubscriptionWithPlan,
    plan: BillingPlan,
    billingPeriod: BillingPeriod,
    periodEnd: Date,
    now: Date,
    tx: Tx = this.db,
  ): Promise<RenewalQuote | null> {
    const chargeAt = RenewalPlanner.firstChargeAt(
      periodEnd,
      subscription.timezone,
      now,
    );
    const settings = await this.settings.read(tx);
    return this.quote(
      PricingCountryResolver.subscriptionPrice(
        subscription,
        plan,
        billingPeriod,
        await this.plans.findAll(tx),
        settings.defaultCountryCode,
        chargeAt,
      ),
      chargeAt,
    );
  }

  /** Only for those who have it on: a change of the plan is not a purchase. */
  async afterPlanChange(
    subscription: SubscriptionWithPlan,
    plan: BillingPlan,
    paidUntil: Date,
    now: Date,
  ): Promise<RenewalQuote | null> {
    const consent = await this.consents.findWorking(
      subscription.id,
      SubscriptionPaymentPurpose.PLAN,
    );
    return (
      consent &&
      this.afterPlanPayment(
        subscription,
        plan,
        subscription.billingPeriod ?? BillingPeriod.MONTH,
        paidUntil,
        now,
      )
    );
  }

  /** A bigger pack has no period: it changes the auto-renewal that is on and does not begin one. */
  async afterAiPayment(
    subscription: SubscriptionWithPlan,
    { kind, dialogs, billingPeriod, periodEnd }: AiPackQuote,
    now: Date,
    tx: Tx = this.db,
  ): Promise<RenewalQuote | null> {
    const period =
      kind === AiAddonPaymentKind.UPGRADE
        ? (
            await this.consents.findWorking(
              subscription.id,
              SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
              tx,
            )
          )?.billingPeriod
        : billingPeriod;
    if (!period) return null;
    const terms = await this.addons.termsOf(
      subscription,
      AiFeature.CLIENT_BOOKING,
      tx,
      now,
    );
    return this.quote(
      AiPackOfferResolver.priceOf(
        await this.packs.findAll(tx),
        terms,
        dialogs,
        period,
      ),
      RenewalPlanner.firstChargeAt(periodEnd, subscription.timezone, now),
    );
  }

  /** Paid without auto-renewal, the purchase switches off the one that is on: it goes on with something else. */
  async isStoppedBy(
    subscription: Pick<SubscriptionWithPlan, 'id'>,
    purpose: SubscriptionPaymentPurpose,
    bought: BoughtTerms,
  ): Promise<boolean> {
    const consent = await this.consents.findWorking(subscription.id, purpose);
    return !!consent && !isSameTerms(consent, bought);
  }

  private quote(
    price: SubscriptionPrice | null,
    chargeAt: Date,
  ): RenewalQuote | null {
    return price && this.providers.forSale(price)?.savedCards
      ? { amount: price.amount, currency: price.currency, chargeAt }
      : null;
  }
}
