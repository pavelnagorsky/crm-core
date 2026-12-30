import { ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import {
  Prisma,
  RenewalProblem,
  RenewalStopReason,
  SavedCard,
  Subscription,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { RenewalAgreement } from '../../payments/renewals/interfaces/renewal-agreement.interface.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { SavedCardService } from '../../payments/renewals/services/saved-card.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { RenewalPlanner } from '../compute/renewal.planner.js';
import { RENEWAL_PURPOSES } from '../constants/renewal-purposes.js';
import { AutoRenewalView } from '../interfaces/auto-renewal-view.interface.js';
import { RenewalPurpose } from '../interfaces/renewal-purpose.type.js';
import { RenewalQuote } from '../interfaces/renewal-quote.interface.js';
import { RenewalWish } from '../interfaces/renewal-wish.interface.js';
import { RenewalOfferService } from './renewal-offer.service.js';
import { RenewalStateService } from './renewal-state.service.js';

type Tx = Prisma.TransactionClient;

/** Auto-renewal as an owner and an administrator use it: look, switch on and off, delete the card. */
@Injectable()
export class AutoRenewalService {
  constructor(
    private readonly db: DatabaseService,
    private readonly subscriptions: SubscriptionService,
    private readonly consents: RenewalConsentService,
    private readonly cards: SavedCardService,
    private readonly offers: RenewalOfferService,
    private readonly states: RenewalStateService,
  ) {}

  card(subscription: Pick<Subscription, 'id'>): Promise<SavedCard | null> {
    return this.cards.findWorking(subscription.id);
  }

  /** Null: it is off and cannot be switched on: there is no card or nothing to buy. */
  async view(
    subscription: SubscriptionWithPlan,
    purpose: RenewalPurpose,
    now = new Date(),
  ): Promise<AutoRenewalView | null> {
    const consent = await this.consents.findWorking(subscription.id, purpose);
    if (consent) {
      const { offer, step } = await this.states.of(
        subscription,
        consent,
        this.db,
        now,
      );
      return {
        purpose,
        enabled: true,
        nextChargeAt: step.nextChargeAt,
        amount: step.amount ?? offer?.price?.amount ?? consent.amount,
        currency: offer?.price?.currency ?? consent.currency,
        billingPeriod: (offer ?? consent).billingPeriod,
        problem: step.problem,
      };
    }
    const card = await this.card(subscription);
    if (!card) return null;
    const offer = await this.offers.current(
      subscription,
      purpose,
      this.db,
      now,
    );
    if (!offer?.price) return null;
    const problem =
      offer.problem ??
      (this.states.canCharge(card, offer) ? null : RenewalProblem.PROVIDER);
    return {
      purpose,
      enabled: false,
      nextChargeAt: problem
        ? null
        : RenewalPlanner.firstChargeAt(
            offer.periodEnd,
            subscription.timezone,
            now,
          ),
      amount: offer.price.amount,
      currency: offer.price.currency,
      billingPeriod: offer.billingPeriod,
      problem,
    };
  }

  /** What is on now, the plan first. */
  async working(
    subscription: SubscriptionWithPlan,
    now = new Date(),
  ): Promise<AutoRenewalView[]> {
    const views = await Promise.all(
      Object.values(RENEWAL_PURPOSES).map((purpose) =>
        this.view(subscription, purpose, now),
      ),
    );
    return views.filter((view) => !!view?.enabled) as AutoRenewalView[];
  }

  /** Checks what goes with a payment: the owner agrees to what the screen showed or sees a new sum. */
  async agreement(
    { brandId }: Pick<Subscription, 'brandId'>,
    { expectedAmount, ...wish }: RenewalWish,
    quote: Pick<RenewalQuote, 'amount'> | null,
    tx: Tx,
  ): Promise<RenewalAgreement> {
    await this.assertOwner(brandId, wish.userId, tx);
    if (!quote)
      throw new AppException(
        ErrorCode.RENEWAL_NOT_AVAILABLE,
        HttpStatus.CONFLICT,
      );
    if (!quote.amount.eq(expectedAmount))
      throw new AppException(
        ErrorCode.PAYMENT_QUOTE_CHANGED,
        HttpStatus.CONFLICT,
      );
    return { ...wish, amount: MoneyUtils.quantize(quote.amount) };
  }

  /** With the card of the business, without a payment now. The caller holds the lock. */
  async agree(
    subscription: SubscriptionWithPlan,
    purpose: RenewalPurpose,
    wish: RenewalWish,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const card = await this.cards.findWorking(subscription.id, tx);
    if (!card)
      throw new AppException(ErrorCode.RENEWAL_NO_CARD, HttpStatus.CONFLICT);
    const offer = await this.offers.current(subscription, purpose, tx, now);
    const canCharge =
      !!offer && !offer.problem && this.states.canCharge(card, offer);
    const price = canCharge ? offer.price : null;
    const agreement = await this.agreement(subscription, wish, price, tx);
    await this.consents.agree(
      subscription,
      { ...offer!, currency: price!.currency },
      agreement,
      tx,
      now,
    );
  }

  async enable(
    brandId: string,
    purpose: RenewalPurpose,
    wish: RenewalWish,
    now = new Date(),
  ): Promise<void> {
    await this.subscriptions.withLock(brandId, (subscription, tx) =>
      this.agree(subscription, purpose, wish, tx, now),
    );
  }

  /** What is off already stays off. */
  async disable(
    brandId: string,
    purpose: RenewalPurpose,
    userId: string,
  ): Promise<void> {
    await this.stopByOwner(brandId, userId, [purpose]);
  }

  /** The client has asked support to switch it off. */
  async disableByAdmin(
    brandId: string,
    purpose: RenewalPurpose,
    comment: string,
    userId: string,
  ): Promise<void> {
    await this.subscriptions.withLock(brandId, (subscription, tx) =>
      this.consents.stop(
        subscription,
        {
          purposes: [purpose],
          reason: RenewalStopReason.ADMIN,
          actor: BillingActors.admin(userId),
          comment,
        },
        tx,
        new Date(),
      ),
    );
  }

  /** Without a card nothing renews itself. */
  async deleteCard(brandId: string, userId: string): Promise<void> {
    await this.stopByOwner(brandId, userId);
  }

  private async stopByOwner(
    brandId: string,
    userId: string,
    purposes?: RenewalPurpose[],
  ): Promise<void> {
    await this.subscriptions.withLock(brandId, async (subscription, tx) => {
      await this.assertOwner(brandId, userId, tx);
      await this.consents.stop(
        subscription,
        {
          purposes,
          reason: RenewalStopReason.OWNER,
          actor: BillingActors.owner(userId),
        },
        tx,
        new Date(),
      );
    });
  }

  /** An administrator, who may do anything elsewhere, switches it off with a reason and the owners get a letter. */
  private async assertOwner(
    brandId: string,
    userId: string,
    tx: Tx,
  ): Promise<void> {
    if (!(await this.consents.isOwner(brandId, userId, tx)))
      throw new ForbiddenException('Only an owner decides about auto-renewal');
  }
}
