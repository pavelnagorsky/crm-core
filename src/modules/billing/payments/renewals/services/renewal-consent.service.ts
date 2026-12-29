import { Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  PaymentSource,
  Prisma,
  ProviderOperation,
  RenewalConsent,
  RenewalStopReason,
  Subscription,
  SubscriptionEventType,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { DatabaseService } from '../../../../../database/database.service.js';
import { AccessService } from '../../../../access/services/access.service.js';
import { DomainEventPublisher } from '../../../../domain-events/services/domain-event-publisher.service.js';
import { BillingActors } from '../../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../../constants/subscription-subject.js';
import { SubscriptionRenewalStopped } from '../../../events/billing.events.js';
import { SubscriptionEventService } from '../../../subscriptions/services/subscription-event.service.js';
import { OnlineTransaction } from '../../online/interfaces/online-transaction.interface.js';
import { RenewalAgreement } from '../interfaces/renewal-agreement.interface.js';
import { RenewalStop } from '../interfaces/renewal-stop.interface.js';
import { RenewalTerms } from '../interfaces/renewal-terms.interface.js';
import {
  AWAITED_CONSENT_WHERE,
  isRenewalExpected,
  WORKING_CONSENT_WHERE,
} from '../rules/working-renewal.rules.js';
import { SavedCardService } from './saved-card.service.js';

type Tx = Prisma.TransactionClient;
type SubscriptionRef = Pick<Subscription, 'id' | 'brandId'>;

/** The owner has done it with their own hands: there is nothing to write to them about. */
const SILENT_REASONS: ReadonlySet<RenewalStopReason> = new Set([
  RenewalStopReason.OWNER,
  RenewalStopReason.REPLACED,
  RenewalStopReason.NO_CARD,
]);

/**
 * Owns RenewalConsent: what an owner has agreed to be charged for by itself. The caller of every change holds the lock
 * of the subscription.
 */
@Injectable()
export class RenewalConsentService {
  constructor(
    private readonly db: DatabaseService,
    private readonly cards: SavedCardService,
    private readonly access: AccessService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  // ─── Reads ───────────────────────────────────────────────────────────────

  findWorking(
    subscriptionId: string,
    purpose: SubscriptionPaymentPurpose,
    tx: Tx = this.db,
  ): Promise<RenewalConsent | null> {
    return tx.renewalConsent.findFirst({
      where: { ...WORKING_CONSENT_WHERE, subscriptionId, purpose },
    });
  }

  findAllWorking(
    subscriptionId: string,
    tx: Tx = this.db,
  ): Promise<RenewalConsent[]> {
    return tx.renewalConsent.findMany({
      where: { ...WORKING_CONSENT_WHERE, subscriptionId },
      orderBy: { purpose: 'asc' },
    });
  }

  /** Businesses with a card or a working consent, for the job. */
  async findBrandIds(): Promise<string[]> {
    const rows = await this.db.subscription.findMany({
      where: {
        OR: [
          { cards: { some: { revokedAt: null } } },
          { consents: { some: WORKING_CONSENT_WHERE } },
        ],
      },
      select: { brandId: true },
      orderBy: { brandId: 'asc' },
    });
    return rows.map(({ brandId }) => brandId);
  }

  /** Of these businesses, the ones whose card will be charged by itself: the usual reminders are not for them. */
  async findExpected(
    brandIds: string[],
    purpose: SubscriptionPaymentPurpose,
    now: Date,
  ): Promise<Set<string>> {
    if (!brandIds.length) return new Set();
    const rows = await this.db.renewalConsent.findMany({
      where: {
        ...WORKING_CONSENT_WHERE,
        purpose,
        subscription: { brandId: { in: brandIds } },
      },
      select: {
        problem: true,
        nextChargeAt: true,
        subscription: { select: { brandId: true } },
      },
    });
    return new Set(
      rows
        .filter((row) => isRenewalExpected(row, now))
        .map(({ subscription }) => subscription.brandId),
    );
  }

  /** The payment was begun by «Оплатить с автопродлением». */
  findAwaited(
    paymentId: string,
    tx: Tx = this.db,
  ): Promise<RenewalConsent | null> {
    return tx.renewalConsent.findFirst({
      where: { ...AWAITED_CONSENT_WHERE, paymentId },
    });
  }

  async isOwner(brandId: string, userId: string, tx: Tx): Promise<boolean> {
    const owners = await this.access.findOwnerIdsByBrands([brandId], tx);
    return !!owners.get(brandId)?.includes(userId);
  }

  // ─── Changes ─────────────────────────────────────────────────────────────

  /** Written with the payment, before the payer sees the page. */
  async request(
    payment: SubscriptionPayment,
    agreement: RenewalAgreement,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const { id: paymentId, subscriptionId, purpose, addonKind } = payment;
    let { billingPeriod } = payment;
    // A bigger pack has no period of its own: the next months are paid as before.
    if (addonKind === AiAddonPaymentKind.UPGRADE)
      billingPeriod =
        (await this.findWorking(subscriptionId, purpose, tx))?.billingPeriod ??
        null;
    if (!billingPeriod)
      throw new Error(`payment ${paymentId} has no period to renew`);
    await tx.renewalConsent.create({
      data: {
        ...agreement,
        subscriptionId,
        paymentId,
        purpose,
        planId: payment.planId,
        addonDialogs: payment.addonDialogs,
        billingPeriod,
        currency: payment.currency,
        createdAt: now,
      },
    });
  }

  /** The owner has a card already and agrees without a payment: from now on. */
  async agree(
    subscription: SubscriptionRef,
    terms: RenewalTerms,
    { userId, ip, consentVersion, amount }: RenewalAgreement,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const { purpose, planId, addonDialogs, billingPeriod, currency } = terms;
    const consent = await tx.renewalConsent.create({
      data: {
        subscriptionId: subscription.id,
        purpose,
        planId,
        addonDialogs,
        billingPeriod,
        currency,
        userId,
        ip,
        consentVersion,
        amount,
        createdAt: now,
      },
    });
    await this.activate(subscription, consent, tx, now);
  }

  /**
   * A payment has just been applied. Its consent starts to work if there is a card and the person is still an owner;
   * a payment for something else without a consent ends the one before.
   */
  async afterPayment(
    subscription: SubscriptionRef,
    payment: SubscriptionPayment,
    operation: ProviderOperation,
    money: OnlineTransaction,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const consent = await this.findAwaited(payment.id, tx);
    if (!consent) {
      await this.endOther(subscription, payment, tx, now);
      return;
    }
    if (!(await this.isOwner(subscription.brandId, consent.userId, tx))) {
      await this.refuse(consent, RenewalStopReason.OWNER_CHANGED, tx, now);
      return;
    }
    const card =
      (await this.cards.keep(
        subscription,
        consent.userId,
        operation,
        money,
        tx,
        now,
      )) ?? (await this.cards.findWorking(subscription.id, tx));
    if (card) await this.activate(subscription, consent, tx, now);
    else await this.refuse(consent, RenewalStopReason.NO_CARD, tx, now);
  }

  /** Switches it off; when nothing is left, the card is deleted. Nothing happens when nothing works. */
  async stop(
    subscription: SubscriptionRef,
    { purposes, reason, actor, comment }: RenewalStop,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const { id: subscriptionId, brandId } = subscription;
    const working = await this.findAllWorking(subscriptionId, tx);
    const stopped = working.filter(
      ({ purpose }) => !purposes || purposes.includes(purpose),
    );
    await tx.renewalConsent.updateMany({
      where: {
        subscriptionId,
        disabledAt: null,
        ...(purposes && { purpose: { in: purposes } }),
      },
      data: { disabledAt: now, disableReason: reason, nextChargeAt: null },
    });
    const card = await this.cards.findWorking(subscriptionId, tx);
    if (stopped.length === working.length)
      await this.cards.revoke(subscriptionId, reason, tx, now);
    for (const consent of stopped)
      await this.events.record(
        subscription,
        SubscriptionEventType.RENEWAL_DISABLED,
        actor,
        { ...described(consent), reason, adminNote: comment },
        tx,
      );
    if (!stopped.length || SILENT_REASONS.has(reason)) return;
    await this.publisher.publish(tx, SubscriptionRenewalStopped, {
      brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscriptionId },
      data: {
        subscriptionId,
        purposes: stopped.map(({ purpose }) => purpose),
        reason,
        cardUserId: card?.userId ?? null,
      },
    });
  }

  /** What the job has found out. */
  async update(
    id: string,
    data: Pick<
      Prisma.RenewalConsentUncheckedUpdateInput,
      | 'problem'
      | 'nextChargeAt'
      | 'amount'
      | 'announcedFor'
      | 'announcedAmount'
      | 'announcedAt'
      | 'announcedChargeAt'
      | 'newAmount'
      | 'newAmountNoticedAt'
    >,
    tx: Tx,
  ): Promise<void> {
    await tx.renewalConsent.update({ where: { id }, data });
  }

  private async activate(
    subscription: SubscriptionRef,
    consent: RenewalConsent,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    await tx.renewalConsent.updateMany({
      where: {
        ...WORKING_CONSENT_WHERE,
        subscriptionId: subscription.id,
        purpose: consent.purpose,
      },
      data: {
        disabledAt: now,
        disableReason: RenewalStopReason.REPLACED,
        nextChargeAt: null,
      },
    });
    await tx.renewalConsent.update({
      where: { id: consent.id },
      data: { activatedAt: now },
    });
    await this.events.record(
      subscription,
      SubscriptionEventType.RENEWAL_ENABLED,
      BillingActors.owner(consent.userId),
      described(consent),
      tx,
    );
  }

  private async refuse(
    { id }: RenewalConsent,
    disableReason: RenewalStopReason,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    await tx.renewalConsent.update({
      where: { id },
      data: { disabledAt: now, disableReason },
    });
  }

  /** A link is paid by anyone and a manager writes down anything: then the consent waits for the owner instead. */
  private async endOther(
    subscription: SubscriptionRef,
    payment: SubscriptionPayment,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const { source, linkId, createdById, addonKind, purpose } = payment;
    if (
      source !== PaymentSource.ONLINE ||
      linkId ||
      !createdById ||
      addonKind === AiAddonPaymentKind.UPGRADE
    )
      return;
    const working = await this.findWorking(subscription.id, purpose, tx);
    if (
      !working ||
      (working.planId === payment.planId &&
        working.addonDialogs === payment.addonDialogs &&
        working.billingPeriod === payment.billingPeriod)
    )
      return;
    await this.stop(
      subscription,
      {
        purposes: [purpose],
        reason: RenewalStopReason.OTHER_PURCHASE,
        actor: BillingActors.owner(createdById),
      },
      tx,
      now,
    );
  }
}

function described({
  purpose,
  billingPeriod,
  addonDialogs,
  amount,
  currency,
}: RenewalConsent): Record<string, unknown> {
  return {
    purpose,
    billingPeriod,
    addonDialogs: addonDialogs ?? undefined,
    amount,
    currency,
  };
}
