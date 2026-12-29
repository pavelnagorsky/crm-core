import { Injectable, Logger } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  Prisma,
  RenewalConsent,
  RenewalStopReason,
  Subscription,
  SubscriptionNoticeKind,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_BRAND_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { AccessService } from '../../../access/services/access.service.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { RequestedPurchase } from '../../interfaces/requested-purchase.type.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { ProviderOperationService } from '../../payments/online/services/provider-operation.service.js';
import { ChargeSettlementService } from '../../payments/renewals/services/charge-settlement.service.js';
import { RenewalAttemptService } from '../../payments/renewals/services/renewal-attempt.service.js';
import { RenewalConsentService } from '../../payments/renewals/services/renewal-consent.service.js';
import { SavedCardService } from '../../payments/renewals/services/saved-card.service.js';
import { PaymentRequestService } from '../../payments/services/payment-request.service.js';
import { SubscriptionNoticeService } from '../../subscriptions/services/subscription-notice.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { RENEWAL_PURPOSES } from '../constants/renewal-purposes.js';
import { RenewalOffer } from '../interfaces/renewal-offer.interface.js';
import { RenewalPurpose } from '../interfaces/renewal-purpose.type.js';
import { RenewalState } from '../interfaces/renewal-state.interface.js';
import { RenewalStateService } from './renewal-state.service.js';

type Tx = Prisma.TransactionClient;

const NOTICES: Record<
  RenewalPurpose,
  Record<'upcoming' | 'waiting' | 'price', SubscriptionNoticeKind>
> = {
  [SubscriptionPaymentPurpose.PLAN]: {
    upcoming: SubscriptionNoticeKind.RENEWAL_UPCOMING,
    waiting: SubscriptionNoticeKind.RENEWAL_INVOICED,
    price: SubscriptionNoticeKind.RENEWAL_PRICE_CHANGED,
  },
  [SubscriptionPaymentPurpose.AI_CLIENT_BOOKING]: {
    upcoming: SubscriptionNoticeKind.AI_RENEWAL_UPCOMING,
    waiting: SubscriptionNoticeKind.AI_RENEWAL_INVOICED,
    price: SubscriptionNoticeKind.AI_RENEWAL_PRICE_CHANGED,
  },
};

/** Moves auto-renewal on: tells about the next charge, charges, stops when the owner has changed. */
@Injectable()
export class RenewalRunService {
  private readonly logger = new Logger(RenewalRunService.name);

  constructor(
    private readonly db: DatabaseService,
    private readonly subscriptions: SubscriptionService,
    private readonly access: AccessService,
    private readonly consents: RenewalConsentService,
    private readonly cards: SavedCardService,
    private readonly states: RenewalStateService,
    private readonly requests: PaymentRequestService,
    private readonly operations: ProviderOperationService,
    private readonly attempts: RenewalAttemptService,
    private readonly charges: ChargeSettlementService,
    private readonly notices: SubscriptionNoticeService,
  ) {}

  /** The number of cards charged. */
  async run(now?: Date): Promise<number> {
    let charged = 0;
    for (const brandId of await this.consents.findBrandIds())
      try {
        // Its own moment for each: a provider may be slow to answer about the one before.
        charged += await this.renew(brandId, now ?? new Date());
      } catch (error) {
        this.logger.error(`renewal of ${brandId} failed: ${String(error)}`);
      }
    return charged;
  }

  private async renew(brandId: string, now: Date): Promise<number> {
    if (await this.stopIfStrange(brandId, now)) return 0;
    let charged = 0;
    for (const purpose of Object.values(RENEWAL_PURPOSES)) {
      // Read anew: the plan may have been paid for a moment ago.
      const subscription = await this.subscriptions.findByBrand(brandId);
      const consent =
        subscription &&
        (await this.consents.findWorking(subscription.id, purpose));
      if (!consent) continue;
      const { step } = await this.states.of(
        subscription,
        consent,
        this.db,
        now,
      );
      if (isDone(consent, step)) continue;
      const operationId = await this.subscriptions.withLock(
        brandId,
        (locked, tx) => this.move(locked, purpose, tx, now),
      );
      if (!operationId) continue;
      await this.charges.send(operationId);
      charged++;
    }
    return charged;
  }

  /** Under the lock and on fresh data. The operation of a charge to send after the commit, if any. */
  private async move(
    subscription: SubscriptionWithPlan,
    purpose: RenewalPurpose,
    tx: Tx,
    now: Date,
  ): Promise<string | null> {
    const consent = await this.consents.findWorking(
      subscription.id,
      purpose,
      tx,
    );
    if (!consent || (await this.strangeness(subscription, tx))) return null;
    const state = await this.states.of(subscription, consent, tx, now);
    const { offer, step } = state;
    const { problem, nextChargeAt, amount, prices, priceNoticeFrom } = step;
    const kinds = NOTICES[purpose];
    const daysBefore = 0;
    if (priceNoticeFrom)
      await this.notices.announce(
        subscription,
        { kind: kinds.price, anchorAt: priceNoticeFrom, daysBefore },
        tx,
      );
    if (step.announces)
      await this.notices.announce(
        subscription,
        { kind: kinds.upcoming, anchorAt: nextChargeAt!, daysBefore },
        tx,
      );
    // Once about an end of the paid period.
    if (step.announcesWaiting)
      await this.notices.record(
        subscription,
        { kind: kinds.waiting, anchorAt: offer!.periodEnd, daysBefore },
        tx,
      );
    await this.consents.update(
      consent.id,
      {
        problem,
        nextChargeAt: step.charges ? null : nextChargeAt,
        ...prices,
        ...(step.announces && {
          announcedFor: offer!.periodEnd,
          announcedAmount: amount,
          announcedAt: now,
          announcedChargeAt: nextChargeAt,
        }),
        // When the request is gone, the owners hear about the charge anew.
        ...(step.waitsForInvoice && {
          announcedFor: null,
          announcedAmount: null,
          announcedAt: null,
          announcedChargeAt: null,
        }),
      },
      tx,
    );
    return step.charges
      ? this.begin(subscription, consent, state, offer!, tx, now)
      : null;
  }

  private async begin(
    subscription: SubscriptionWithPlan,
    consent: RenewalConsent,
    { card, attempts, step }: RenewalState,
    offer: RenewalOffer,
    tx: Tx,
    now: Date,
  ): Promise<string> {
    const payment = await this.requests.createCharge(
      subscription,
      purchaseOf(offer),
      card!,
      { ...offer.price!, amount: step.amount! },
      tx,
      now,
    );
    const { id } = await this.operations.createCharge(payment, card!, tx, now);
    await this.attempts.create(
      consent,
      card!,
      payment,
      { periodEnd: offer.periodEnd, number: attempts + 1 },
      tx,
      now,
    );
    return id;
  }

  /** The business is deleted, or the card or a consent is of somebody who does not own it any more. */
  private async stopIfStrange(brandId: string, now: Date): Promise<boolean> {
    const subscription = await this.subscriptions.findByBrand(brandId);
    if (!subscription || !(await this.strangeness(subscription, this.db)))
      return !subscription;
    await this.subscriptions.withLock(brandId, async (locked, tx) => {
      const reason = await this.strangeness(locked, tx);
      if (reason)
        await this.consents.stop(
          locked,
          { reason, actor: BillingActors.system() },
          tx,
          now,
        );
    });
    return true;
  }

  private async strangeness(
    { id, brandId }: Pick<Subscription, 'id' | 'brandId'>,
    tx: Tx,
  ): Promise<RenewalStopReason | null> {
    const isAlive = await tx.subscription.count({
      where: { id, brand: ACTIVE_BRAND_WHERE },
    });
    if (!isAlive) return RenewalStopReason.BRAND_DELETED;
    const owners =
      (await this.access.findOwnerIdsByBrands([brandId], tx)).get(brandId) ??
      [];
    const card = await this.cards.findWorking(id, tx);
    const people = [
      ...(card ? [card] : []),
      ...(await this.consents.findAllWorking(id, tx)),
    ];
    return people.every(({ userId }) => owners.includes(userId))
      ? null
      : RenewalStopReason.OWNER_CHANGED;
  }
}

function isDone(consent: RenewalConsent, step: RenewalState['step']): boolean {
  return (
    !step.announces &&
    !step.announcesWaiting &&
    !(step.waitsForInvoice && consent.announcedFor) &&
    !step.charges &&
    !Object.keys(step.prices).length &&
    step.problem === consent.problem &&
    step.nextChargeAt?.getTime() === consent.nextChargeAt?.getTime()
  );
}

function purchaseOf({
  purpose,
  planId,
  planName,
  addonDialogs,
  billingPeriod,
}: RenewalOffer): RequestedPurchase {
  return purpose === SubscriptionPaymentPurpose.PLAN
    ? { purpose, planId, planName, billingPeriod }
    : {
        purpose,
        billingPeriod,
        addonDialogs,
        addonKind: AiAddonPaymentKind.PERIOD,
      };
}
