import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingActorRole,
  PaymentSource,
  Prisma,
  RenewalStopReason,
  SavedCard,
  Subscription,
  SubscriptionEventType,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { LinkRevokeReason } from '../../enums/link-revoke-reason.enum.js';
import { PaymentCloseReason } from '../../enums/payment-close-reason.enum.js';
import { OnlineDeclineReason } from '../online/enums/online-decline-reason.enum.js';
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import {
  CHARGE_LIFETIME_MS,
  PAGE_LIFETIME_MS,
} from '../online/constants/online-payment-timing.js';
import { ProviderOperationService } from '../online/services/provider-operation.service.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { EventPayload } from '../../compute/event-payload.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionPaymentRequested } from '../../events/billing.events.js';
import { AiPaymentRequestInput } from '../../interfaces/ai-payment-request-input.interface.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { PaymentCancelOptions } from '../../interfaces/payment-cancel-options.interface.js';
import { PaymentLinkWithPayments } from '../../interfaces/payment-link-with-payments.interface.js';
import { PaymentRequestInput } from '../../interfaces/payment-request-input.interface.js';
import { RequestedPurchase } from '../../interfaces/requested-purchase.type.js';
import { SubscriptionPrice } from '../../interfaces/subscription-price.interface.js';
import { ServicePaymentInput } from '../../interfaces/service-payment-input.interface.js';
import { openPaymentOf } from '../../rules/open-payment.rules.js';
import { AWAITS_MANAGER_WHERE } from '../../rules/awaits-manager.rules.js';
import { isSamePurchase } from '../../rules/same-purchase.rules.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { SubscriptionPeriodService } from '../../subscriptions/services/subscription-period.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { RenewalAgreement } from '../renewals/interfaces/renewal-agreement.interface.js';
import { RenewalConsentService } from '../renewals/services/renewal-consent.service.js';
import { PaymentLinkService } from './payment-link.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

type Tx = Prisma.TransactionClient;
type RequestedBy = Pick<
  PaymentRequestInput,
  'price' | 'actor' | 'provider' | 'renewal'
>;
type UnpaidStatus = keyof typeof UNPAID_EVENTS;
type CloseReason = PaymentCloseReason | OnlineDeclineReason | null;

const UNPAID_EVENTS = {
  [SubscriptionPaymentStatus.CANCELED]: SubscriptionEventType.PAYMENT_CANCELED,
  [SubscriptionPaymentStatus.FAILED]: SubscriptionEventType.PAYMENT_FAILED,
  [SubscriptionPaymentStatus.EXPIRED]: SubscriptionEventType.PAYMENT_EXPIRED,
} as const;

/** After these a link made before offers what is not sold any more. */
const OUTDATING: ReadonlySet<PaymentCloseReason> = new Set([
  PaymentCloseReason.PlanChanged,
  PaymentCloseReason.TermsChanged,
  PaymentCloseReason.CountryChanged,
]);

const priceColumns = ({
  countryCode,
  currency,
  amount,
}: SubscriptionPrice) => ({
  countryCode,
  currency,
  amount: MoneyUtils.quantize(amount),
});

/** Lifecycle of a PENDING request: created, canceled or expired (plan section 4.2). */
@Injectable()
export class PaymentRequestService {
  constructor(
    private readonly db: DatabaseService,
    private readonly payments: SubscriptionPaymentService,
    private readonly subscriptions: SubscriptionService,
    private readonly events: SubscriptionEventService,
    private readonly periods: SubscriptionPeriodService,
    private readonly settings: BillingSettingsService,
    private readonly publisher: DomainEventPublisher,
    private readonly operations: ProviderOperationService,
    private readonly links: PaymentLinkService,
    private readonly renewals: RenewalConsentService,
  ) {}

  /**
   * Request for renewal (plan section 4.2, step 2). The caller has locked the row
   * and checked the plan, price and usage.
   */
  async create(
    subscription: Subscription,
    input: PaymentRequestInput,
    tx: Tx,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    const payment = await this.open(
      subscription,
      {
        purpose: SubscriptionPaymentPurpose.PLAN,
        planId: input.plan.id,
        planName: input.plan.name,
        billingPeriod: input.billingPeriod,
        ownerComment: input.comment,
        linkId: input.linkId,
      },
      input,
      tx,
      now,
    );
    if (payment.source === PaymentSource.MANUAL)
      await this.periods.extendGraceForRequest(
        subscription,
        input.actor,
        tx,
        now,
      );
    return payment;
  }

  /** Request for the AI: another one than of the plan, both may be open. It gives no grace days to anything. */
  createForAi(
    subscription: Subscription,
    { quote, actor, provider, linkId, renewal }: AiPaymentRequestInput,
    tx: Tx,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    return this.open(
      subscription,
      {
        purpose: SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
        billingPeriod: quote.billingPeriod,
        addonKind: quote.kind,
        addonDialogs: quote.dialogs,
        addonPeriodIds: quote.monthIds,
        linkId,
      },
      { price: quote.price, actor, provider, renewal },
      tx,
      now,
      quote.validUntil,
    );
  }

  /** A service of ours: several may be open side by side, one for a link. */
  createForService(
    subscription: Subscription,
    { title, price, actor, provider, linkId }: ServicePaymentInput,
    tx: Tx,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    return this.open(
      subscription,
      { purpose: SubscriptionPaymentPurpose.OTHER, title, linkId },
      { price, actor, provider },
      tx,
      now,
    );
  }

  /**
   * The saved card is about to be charged for the next period: the payment, the consent it follows from and the provider
   * are chosen by the caller, who has seen that nothing else is open.
   */
  async createCharge(
    subscription: Subscription,
    what: RequestedPurchase,
    card: SavedCard,
    price: SubscriptionPrice,
    tx: Tx,
    now: Date,
  ): Promise<SubscriptionPayment> {
    const { id: subscriptionId, brandId } = subscription;
    const actor = BillingActors.system();
    const [rival] = await this.payments.findRivals(
      { brandId, purpose: what.purpose, linkId: null },
      tx,
    );
    if (rival) throw new Error(`payment ${rival.id} is still open`);
    const payment = await tx.subscriptionPayment.create({
      data: {
        ...what,
        ...priceColumns(price),
        subscriptionId,
        brandId,
        source: PaymentSource.ONLINE,
        providerCode: card.providerCode,
        providerAccount: card.providerAccount,
        createdById: actor.id,
        createdByRole: actor.role,
        createdAt: now,
        expiresAt: new Date(now.getTime() + CHARGE_LIFETIME_MS),
      },
    });
    await this.events.record(
      subscription,
      SubscriptionEventType.PAYMENT_CREATED,
      actor,
      EventPayload.payment(payment),
      tx,
    );
    return payment;
  }

  /**
   * Cancels the open request of this purpose; when it is not sold on these terms any more, the links and the payments
   * begun by them too. Nothing is canceled while money is moving.
   */
  async cancelPending(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
    purpose: SubscriptionPaymentPurpose,
    actor: BillingActor,
    reason: PaymentCloseReason,
    tx: Tx,
    now = new Date(),
  ): Promise<void> {
    const isOutdating = OUTDATING.has(reason);
    const open = await this.payments.findAllPending(
      {
        brandId: subscription.brandId,
        purpose,
        linkId: isOutdating ? undefined : null,
      },
      tx,
    );
    await this.closeAll(open, actor, reason, tx, now);
    if (isOutdating)
      await this.links.revokeAll(
        subscription,
        purpose,
        LinkRevokeReason.TermsChanged,
        actor,
        tx,
        now,
      );
  }

  /** A new link for the plan or for the AI takes the place of the ones before. The request of the owner stays. */
  async replaceLinks(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
    purpose: SubscriptionPaymentPurpose,
    actor: BillingActor,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    const open = await this.payments.findAllPending(
      { brandId: subscription.brandId, purpose, linkId: { not: null } },
      tx,
    );
    await this.closeAll(open, actor, PaymentCloseReason.Replaced, tx, now);
    await this.links.revokeAll(
      subscription,
      purpose,
      LinkRevokeReason.Replaced,
      actor,
      tx,
      now,
    );
  }

  /** «Отключить ссылку»: the payment somebody has begun by it is closed too, unless its money is moving. */
  async closeLink(
    link: PaymentLinkWithPayments,
    actor: BillingActor,
    tx: Tx,
    now = new Date(),
  ): Promise<void> {
    const open = openPaymentOf(link);
    await this.closeAll(
      open ? [open] : [],
      actor,
      PaymentCloseReason.LinkRevoked,
      tx,
      now,
    );
    if (!link.revokedAt)
      await this.links.revoke(link, LinkRevokeReason.ByAdmin, actor, tx, now);
  }

  /** `paid` has got its money: an open payment left beside it would be taken a second time. */
  async closePaidOtherwise(
    paid: SubscriptionPayment,
    actor: BillingActor,
    tx: Tx,
  ): Promise<void> {
    if (paid.purpose !== SubscriptionPaymentPurpose.OTHER)
      await this.links.revokeAll(
        { id: paid.subscriptionId },
        paid.purpose,
        LinkRevokeReason.PaidOtherwise,
        actor,
        tx,
      );
    for (const payment of await this.payments.findRivals(paid, tx))
      await this.closeUnpaid(
        payment,
        actor,
        PaymentCloseReason.PaidOtherwise,
        tx,
      );
  }

  /**
   * An online payment has ended without money for the business. One that is not open any more stays as it is. False: the
   * provider may still be taking the money by another transaction than the one that has ended (`endedUid`).
   */
  async closeOnline(
    { id, brandId }: Pick<SubscriptionPayment, 'id' | 'brandId'>,
    {
      status,
      reason = null,
      endedUid = null,
    }: {
      status: UnpaidStatus;
      reason?: CloseReason;
      endedUid?: string | null;
    },
    now = new Date(),
  ): Promise<boolean> {
    return this.subscriptions.withLock(brandId, async (_, tx) => {
      const payment = await this.payments.findById(id, tx);
      if (payment.status !== SubscriptionPaymentStatus.PENDING) return true;
      if (await this.operations.isMoneyMoving(id, endedUid, tx, now))
        return false;
      await this.closeUnpaid(
        payment,
        BillingActors.provider(),
        reason,
        tx,
        status,
      );
      return true;
    });
  }

  /** «Реквизиты отправлены»: the platform waits for the money from now on. A repeat keeps the first date. */
  async markDetailsSent(
    id: string,
    actor: BillingActor,
    now = new Date(),
  ): Promise<SubscriptionPayment> {
    const { brandId } = await this.payments.findById(id);
    return this.subscriptions.withLock(brandId, async (subscription, tx) => {
      const payment = await this.payments.findById(id, tx);
      if (payment.status !== SubscriptionPaymentStatus.PENDING)
        throw new AppException(
          ErrorCode.SUBSCRIPTION_PAYMENT_NOT_OPEN,
          HttpStatus.CONFLICT,
          { status: payment.status },
        );
      if (payment.detailsSentAt) return payment;
      const sent = await tx.subscriptionPayment.update({
        where: { id },
        data: { detailsSentAt: now },
      });
      await this.events.record(
        subscription,
        SubscriptionEventType.PAYMENT_DETAILS_SENT,
        actor,
        EventPayload.payment(sent),
        tx,
      );
      return sent;
    });
  }

  /** The owner (brandId set) cancels an open request; the admin closes an expired one too: «Закрыть без оплаты». */
  async cancel(
    id: string,
    actor: BillingActor,
    options: PaymentCancelOptions = {},
  ): Promise<SubscriptionPayment> {
    const payment = options.brandId
      ? await this.payments.findForBrand(options.brandId, id)
      : await this.payments.findById(id);
    const byOwner = actor.role === BillingActorRole.OWNER;
    return this.subscriptions.withLock(payment.brandId, async (_, tx) => {
      await this.operations.assertLeftAlone(id, tx, new Date());
      const { count } = await tx.subscriptionPayment.updateMany({
        where: {
          id,
          status: {
            in: byOwner
              ? [SubscriptionPaymentStatus.PENDING]
              : [
                  SubscriptionPaymentStatus.PENDING,
                  SubscriptionPaymentStatus.EXPIRED,
                ],
          },
        },
        data: {
          status: SubscriptionPaymentStatus.CANCELED,
          failureReason: byOwner
            ? PaymentCloseReason.CanceledByOwner
            : PaymentCloseReason.CanceledByAdmin,
          adminNote: options.adminNote ?? undefined,
        },
      });
      const current = await tx.subscriptionPayment.findUniqueOrThrow({
        where: { id },
      });
      if (!count)
        throw new AppException(
          ErrorCode.SUBSCRIPTION_PAYMENT_NOT_CANCELABLE,
          HttpStatus.CONFLICT,
          { status: current.status },
        );
      if (payment.source === PaymentSource.ONLINE)
        await this.operations.dropUnopened(id, tx);
      await this.events.record(
        { id: current.subscriptionId, brandId: current.brandId },
        SubscriptionEventType.PAYMENT_CANCELED,
        actor,
        { ...EventPayload.payment(current), reason: current.failureReason },
        tx,
      );
      return current;
    });
  }

  /** Brand deletion (plan section 4.7): the open requests are canceled in the same transaction. */
  async cancelOpenPayments(brandId: string, tx: Tx): Promise<void> {
    const subscription = await this.subscriptions.lock(brandId, tx);
    if (!subscription) return;
    const open = await tx.subscriptionPayment.findMany({
      where: {
        subscriptionId: subscription.id,
        status: SubscriptionPaymentStatus.PENDING,
      },
    });
    for (const payment of open)
      await this.closeUnpaid(
        payment,
        BillingActors.system(),
        PaymentCloseReason.BrandDeleted,
        tx,
      );
    await this.renewals.stop(
      subscription,
      {
        reason: RenewalStopReason.BRAND_DELETED,
        actor: BillingActors.system(),
      },
      tx,
      new Date(),
    );
  }

  /**
   * Requests to a manager past expiresAt → EXPIRED in one statement. Returns the expired payments. An online one ends
   * when its provider says so.
   */
  async expireDue(now = new Date()): Promise<SubscriptionPayment[]> {
    const expired = await this.db.$transaction(async (tx) => {
      const rows = await tx.subscriptionPayment.updateManyAndReturn({
        where: {
          ...AWAITS_MANAGER_WHERE,
          expiresAt: { lt: now },
        },
        data: { status: SubscriptionPaymentStatus.EXPIRED },
      });
      await this.events.recordMany(
        rows.map((p) => ({
          subscription: { id: p.subscriptionId, brandId: p.brandId },
          payload: EventPayload.payment(p),
        })),
        SubscriptionEventType.PAYMENT_EXPIRED,
        BillingActors.system(),
        tx,
      );
      return rows;
    });
    await this.subscriptions.invalidateMany(expired.map((p) => p.brandId));
    return expired;
  }

  /** The caller holds the lock and knows that the payment is open. */
  async closeUnpaid(
    { id, subscriptionId, brandId, source }: SubscriptionPayment,
    actor: BillingActor,
    reason: CloseReason,
    tx: Tx,
    status: UnpaidStatus = SubscriptionPaymentStatus.CANCELED,
  ): Promise<SubscriptionPayment> {
    const closed = await tx.subscriptionPayment.update({
      where: { id },
      data: { status, failureReason: reason },
    });
    if (source === PaymentSource.ONLINE)
      await this.operations.dropUnopened(id, tx);
    await this.events.record(
      { id: subscriptionId, brandId },
      UNPAID_EVENTS[status],
      actor,
      { ...EventPayload.payment(closed), reason: reason ?? undefined },
      tx,
    );
    return closed;
  }

  private async closeAll(
    open: SubscriptionPayment[],
    actor: BillingActor,
    reason: PaymentCloseReason,
    tx: Tx,
    now: Date,
  ): Promise<void> {
    await this.operations.assertAllLeftAlone(open, tx, now);
    for (const payment of open)
      await this.closeUnpaid(payment, actor, reason, tx);
  }

  /**
   * A new open payment instead of the one of the same business or of the same link; the others stay until somebody pays.
   * The same one online is offered again as it is.
   */
  private async open(
    subscription: Subscription,
    what: RequestedPurchase,
    { price, actor, provider, renewal }: RequestedBy,
    tx: Tx,
    now: Date,
    validUntil: Date | null = null,
  ): Promise<SubscriptionPayment> {
    const { id: subscriptionId, brandId } = subscription;
    const linkId = what.linkId ?? null;
    const wanted = {
      ...what,
      linkId,
      ...priceColumns(price),
      source: provider ? PaymentSource.ONLINE : PaymentSource.MANUAL,
      providerCode: provider?.code ?? null,
      providerAccount: provider?.account ?? null,
      createdById: actor.id,
      createdByRole: actor.role,
    };
    const rivals = await this.payments.findRivals(
      { brandId, purpose: what.purpose, linkId },
      tx,
    );
    await this.operations.assertAllLeftAlone(rivals, tx, now);
    const pending = rivals.find((rival) => rival.linkId === linkId);
    if (pending) {
      if (
        provider &&
        isSamePurchase(pending, wanted) &&
        (await this.isSameAgreement(pending.id, renewal, tx)) &&
        (await this.operations.isPageOffered(pending.id, tx, now))
      )
        return pending;
      await this.closeUnpaid(pending, actor, PaymentCloseReason.Replaced, tx);
    }
    const dueAt = provider
      ? new Date(now.getTime() + PAGE_LIFETIME_MS)
      : TimeUtils.addDaysInTz(
          now,
          (await this.settings.read(tx)).paymentRequestTtlDays,
          subscription.timezone,
        );
    const payment = await tx.subscriptionPayment.create({
      data: {
        ...wanted,
        subscriptionId,
        brandId,
        expiresAt: validUntil && validUntil < dueAt ? validUntil : dueAt,
      },
    });
    await this.events.record(
      subscription,
      SubscriptionEventType.PAYMENT_CREATED,
      actor,
      EventPayload.payment(payment),
      tx,
    );
    if (renewal) await this.renewals.request(payment, renewal, tx, now);
    if (provider) await this.operations.createPage(payment, provider, tx);
    else await this.tellManager(payment, actor, tx);
    return payment;
  }

  /** The page offered again keeps the card or does not, as it was opened. */
  private async isSameAgreement(
    paymentId: string,
    renewal: RenewalAgreement | undefined,
    tx: Tx,
  ): Promise<boolean> {
    const awaited = await this.renewals.findAwaited(paymentId, tx);
    if (!awaited || !renewal) return !awaited && !renewal;
    return (
      awaited.userId === renewal.userId &&
      awaited.consentVersion === renewal.consentVersion &&
      awaited.amount.eq(renewal.amount)
    );
  }

  private async tellManager(
    { id, subscriptionId, brandId, purpose }: SubscriptionPayment,
    actor: BillingActor,
    tx: Tx,
  ): Promise<void> {
    await this.publisher.publish(tx, SubscriptionPaymentRequested, {
      brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscriptionId },
      data: { subscriptionId, paymentId: id, purpose },
    });
  }
}
