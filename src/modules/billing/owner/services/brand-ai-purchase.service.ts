import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  AiFeature,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { PaymentCloseReason } from '../../enums/payment-close-reason.enum.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { AiPackOfferResolver } from '../../compute/ai-pack-offer.resolver.js';
import { AiPackQuoteCalculator } from '../../compute/ai-pack-quote.calculator.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { CreateAiPaymentDto } from '../../dto/create-ai-payment.dto.js';
import { AiAddonTerms } from '../../interfaces/ai-addon-terms.interface.js';
import { AiPackChoice } from '../../interfaces/ai-pack-choice.interface.js';
import { AiPackOffer } from '../../interfaces/ai-pack-offer.interface.js';
import { PayableAiPackQuote } from '../../interfaces/payable-ai-pack-quote.interface.js';
import { PaymentWithNextAction } from '../../interfaces/payment-with-next-action.interface.js';
import { OnlinePaymentCheckService } from '../../payments/online/services/online-payment-check.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { AutoRenewalService } from '../../renewals/services/auto-renewal.service.js';
import { RenewalQuoteService } from '../../renewals/services/renewal-quote.service.js';
import { PurchaseOfferService } from '../../usage/services/purchase-offer.service.js';
import { BrandPaymentStartService } from './brand-payment-start.service.js';

const FEATURE = AiFeature.CLIENT_BOOKING;
const PURPOSE = SubscriptionPaymentPurpose.AI_CLIENT_BOOKING;

/** An owner buys the AI for clients: packs, what is paid now, the request. The plan is not touched. */
@Injectable()
export class BrandAiPurchaseService {
  constructor(
    private readonly subscriptions: SubscriptionService,
    private readonly addons: AiAddonService,
    private readonly packs: AiPackService,
    private readonly sales: PurchaseOfferService,
    private readonly requests: PaymentRequestService,
    private readonly payments: SubscriptionPaymentService,
    private readonly starts: BrandPaymentStartService,
    private readonly checks: OnlinePaymentCheckService,
    private readonly renewalQuotes: RenewalQuoteService,
    private readonly renewals: AutoRenewalService,
  ) {}

  async offers(terms: AiAddonTerms): Promise<AiPackOffer[]> {
    return AiPackOfferResolver.offers(await this.packs.findAll(), terms);
  }

  pending(brandId: string): Promise<SubscriptionPayment | null> {
    return this.payments.findPendingByBrand(brandId, PURPOSE);
  }

  async quote(
    brandId: string,
    choice: AiPackChoice,
    now = new Date(),
  ): Promise<PayableAiPackQuote> {
    const terms = await this.addons.terms(brandId, FEATURE, undefined, now);
    if (!terms)
      throw new AppException(
        ErrorCode.SUBSCRIPTION_NOT_STARTED,
        HttpStatus.CONFLICT,
      );
    const quote = AiPackQuoteCalculator.quote(
      terms,
      await this.packs.findAll(),
      choice,
      now,
    );
    return {
      ...quote,
      canPayOnline: this.starts.canPayOnline(quote.price),
      renewal: await this.renewalQuotes.afterAiPayment(
        terms.subscription,
        quote,
        now,
      ),
      // A bigger pack is not a new term: auto-renewal goes on or waits for the owner.
      stopsRenewal:
        quote.kind !== AiAddonPaymentKind.UPGRADE &&
        (await this.renewalQuotes.isStoppedBy(terms.subscription, PURPOSE, {
          planId: null,
          addonDialogs: quote.dialogs,
          billingPeriod: quote.billingPeriod,
        })),
    };
  }

  /** Counted anew under the lock: the owner pays what the screen showed or sees a new sum. */
  async request(
    brandId: string,
    { expectedAmount, way, renewal: wish, ...choice }: CreateAiPaymentDto,
    userId: string,
    ip: string,
    now = new Date(),
  ): Promise<PaymentWithNextAction> {
    const actor = BillingActors.owner(userId);
    await this.checks.beforeChange(brandId, PURPOSE, actor);
    const payment = await this.subscriptions.withLock(
      brandId,
      async (subscription, tx) => {
        const quote = await this.sales.ai(subscription, choice, tx, now);
        if (!quote.price.amount.eq(expectedAmount))
          throw new AppException(
            ErrorCode.AI_QUOTE_CHANGED,
            HttpStatus.CONFLICT,
          );
        const provider = this.starts.provider(way, quote.price);
        const renewal =
          wish &&
          (await this.renewals.agreement(
            subscription,
            { ...wish, userId, ip },
            provider &&
              (await this.renewalQuotes.afterAiPayment(
                subscription,
                quote,
                now,
                tx,
              )),
            tx,
          ));
        return this.requests.createForAi(
          subscription,
          { quote, actor, provider, renewal },
          tx,
          now,
        );
      },
    );
    return this.starts.start(payment, userId);
  }

  /** Without an open request nothing happens: it may have just been paid or expired. */
  async cancelPending(brandId: string, userId: string): Promise<void> {
    const actor = BillingActors.owner(userId);
    await this.checks.beforeChange(brandId, PURPOSE, actor);
    await this.subscriptions.withLock(brandId, (subscription, tx) =>
      this.requests.cancelPending(
        subscription,
        PURPOSE,
        actor,
        PaymentCloseReason.CanceledByOwner,
        tx,
      ),
    );
  }
}
