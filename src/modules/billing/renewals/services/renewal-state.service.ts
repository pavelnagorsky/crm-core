import { Injectable } from '@nestjs/common';
import {
  PaymentRefundState,
  Prisma,
  RenewalConsent,
  SavedCard,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { OnlineProviders } from '../../payments/online/services/online-providers.service.js';
import { RenewalAttemptService } from '../../payments/renewals/services/renewal-attempt.service.js';
import { SavedCardService } from '../../payments/renewals/services/saved-card.service.js';
import { SubscriptionPaymentService } from '../../payments/services/subscription-payment.service.js';
import { awaitsManager } from '../../rules/awaits-manager.rules.js';
import { LOST_CHARGE_WHERE } from '../../rules/lost-charge.rules.js';
import { UNRESOLVED_MONEY_WHERE } from '../../rules/unresolved-money.rules.js';
import { RenewalPlanner } from '../compute/renewal.planner.js';
import { RenewalOffer } from '../interfaces/renewal-offer.interface.js';
import { RenewalQuestion } from '../interfaces/renewal-question.interface.js';
import { RenewalState } from '../interfaces/renewal-state.interface.js';
import { RenewalOfferService } from './renewal-offer.service.js';

type Tx = Prisma.TransactionClient;

/** Reads all that decides about a consent. The job and the screens get the same answer. */
@Injectable()
export class RenewalStateService {
  constructor(
    private readonly offers: RenewalOfferService,
    private readonly payments: SubscriptionPaymentService,
    private readonly providers: OnlineProviders,
    private readonly cards: SavedCardService,
    private readonly attempts: RenewalAttemptService,
  ) {}

  async of(
    subscription: SubscriptionWithPlan,
    consent: RenewalConsent,
    tx: Tx,
    now: Date,
  ): Promise<RenewalState> {
    const { id, timezone } = subscription;
    const offer = await this.offers.current(
      subscription,
      consent.purpose,
      tx,
      now,
    );
    const card = await this.cards.findWorking(id, tx);
    const ofPeriod = offer
      ? await this.attempts.findOfPeriod(consent, offer.periodEnd, tx)
      : [];
    return {
      offer,
      card,
      attempts: ofPeriod.length,
      step: RenewalPlanner.step({
        consent,
        offer,
        attempts: ofPeriod.filter(({ consentId }) => consentId === consent.id),
        canCharge: !!offer && this.canCharge(card, offer),
        ...(offer
          ? await this.holds(subscription, offer, tx)
          : { isHeld: true, isInvoiced: false, isLost: false }),
        timezone,
        now,
      }),
    };
  }

  /** By the provider that keeps the card, even when new payments go to another one. */
  canCharge(card: SavedCard | null, { price }: RenewalOffer): boolean {
    const provider =
      card && this.providers.find(card.providerCode, card.providerAccount);
    return !!provider?.savedCards && !!price && provider.supports(price);
  }

  /**
   * Somebody is paying, a refund has begun, money is not sorted out, nobody knows how the last charge ended, or the AI
   * would go on in a closed business.
   */
  private async holds(
    { id: subscriptionId, brandId, accessEndsAt }: SubscriptionWithPlan,
    { purpose, periodEnd }: RenewalOffer,
    tx: Tx,
  ): Promise<Pick<RenewalQuestion, 'isHeld' | 'isInvoiced' | 'isLost'>> {
    const isLeft =
      purpose !== SubscriptionPaymentPurpose.PLAN && accessEndsAt <= periodEnd;
    const payment = { subscriptionId, purpose };
    const [open, refunds, money, lost] = [
      await this.payments.findAllPending({ brandId, purpose }, tx),
      await tx.paymentRefund.count({
        where: { state: PaymentRefundState.PENDING, payment },
      }),
      await tx.providerTransaction.count({
        where: { ...UNRESOLVED_MONEY_WHERE, payment },
      }),
      await tx.providerOperation.count({
        where: { ...LOST_CHARGE_WHERE, payment },
      }),
    ];
    return {
      isHeld: isLeft || !!open.length || !!refunds || !!money || !!lost,
      isInvoiced: open.some(awaitsManager),
      isLost: !!lost,
    };
  }
}
