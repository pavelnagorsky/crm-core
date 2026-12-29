import { ForbiddenException, HttpStatus, Injectable } from '@nestjs/common';
import {
  Prisma,
  RenewalStopReason,
  SavedCard,
  Subscription,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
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

  /** Null: it is off and there is no card to switch it on with. */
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
        problem: step.problem,
      };
    }
    if (!(await this.card(subscription))) return null;
    const offer = await this.offers.current(
      subscription,
      purpose,
      this.db,
      now,
    );
    return offer?.price
      ? {
          purpose,
          enabled: false,
          nextChargeAt: offer.problem
            ? null
            : RenewalPlanner.firstChargeAt(
                offer.periodEnd,
                subscription.timezone,
                now,
              ),
          amount: offer.price.amount,
          currency: offer.price.currency,
          problem: offer.problem,
        }
      : null;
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
    if (!(await this.consents.isOwner(brandId, wish.userId, tx)))
      throw new ForbiddenException('Only an owner agrees to auto-renewal');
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
    if (!(await this.cards.findWorking(subscription.id, tx)))
      throw new AppException(ErrorCode.RENEWAL_NO_CARD, HttpStatus.CONFLICT);
    const offer = await this.offers.current(subscription, purpose, tx, now);
    const price = offer?.problem ? null : offer?.price;
    const agreement = await this.agreement(
      subscription,
      wish,
      price ?? null,
      tx,
    );
    await this.consents.agree(
      subscription,
      { ...offer!, currency: price!.currency, amount: agreement.amount },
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
    await this.stop(brandId, {
      purposes: [purpose],
      reason: RenewalStopReason.OWNER,
      actor: BillingActors.owner(userId),
    });
  }

  /** The client has asked support to switch it off. */
  async disableByAdmin(
    brandId: string,
    purpose: RenewalPurpose,
    comment: string,
    userId: string,
  ): Promise<void> {
    await this.stop(brandId, {
      purposes: [purpose],
      reason: RenewalStopReason.ADMIN,
      actor: BillingActors.admin(userId),
      comment,
    });
  }

  /** Without a card nothing renews itself. */
  async deleteCard(brandId: string, userId: string): Promise<void> {
    await this.stop(brandId, {
      reason: RenewalStopReason.OWNER,
      actor: BillingActors.owner(userId),
    });
  }

  private async stop(
    brandId: string,
    how: {
      purposes?: RenewalPurpose[];
      reason: RenewalStopReason;
      actor: BillingActor;
      comment?: string;
    },
  ): Promise<void> {
    await this.subscriptions.withLock(brandId, (subscription, tx) =>
      this.consents.stop(subscription, how, tx, new Date()),
    );
  }
}
