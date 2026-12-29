import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BillingActorRole,
  PaymentSource,
  Prisma,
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
import { PAGE_LIFETIME_MS } from '../online/constants/online-payment-timing.js';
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
import { ServicePaymentInput } from '../../interfaces/service-payment-input.interface.js';
import { openPaymentOf } from '../../rules/open-payment.rules.js';
import { AWAITS_MANAGER_WHERE } from '../../rules/awaits-manager.rules.js';
import { isSamePurchase } from '../../rules/same-purchase.rules.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { SubscriptionPeriodService } from '../../subscriptions/services/subscription-period.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { PaymentLinkService } from './payment-link.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

type Tx = Prisma.TransactionClient;
type RequestedBy = Pick<PaymentRequestInput, 'price' | 'actor' | 'provider'>;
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
    { quote, actor, provider, linkId }: AiPaymentRequestInput,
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
      { price: quote.price, actor, provider },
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

  /** Cancels the open payment of this purpose, unless its money is moving; returns it when there was one. */
  async cancelPending(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
    purpose: SubscriptionPaymentPurpose,
    actor: BillingActor,
    reason: PaymentCloseReason,
    tx: Tx,
    now = new Date(),
  ): Promise<SubscriptionPayment | null> {
    if (OUTDATING.has(reason))
      await this.links.revokeAll(
        subscription,
        purpose,
        LinkRevokeReason.TermsChanged,
        actor,
        tx,
        now,
      );
    const pending = await this.findOpen(subscription, { purpose }, tx);
    if (!pending) return null;
    await this.operations.assertLeftAlone(pending.id, tx, now);
    return this.closeUnpaid(pending, actor, reason, tx);
  }

  /** «Отключить ссылку»: the payment somebody has begun by it is closed too, unless its money is moving. */
  async closeLink(
    link: PaymentLinkWithPayments,
    actor: BillingActor,
    tx: Tx,
    now = new Date(),
  ): Promise<void> {
    const open = openPaymentOf(link);
    if (open) {
      await this.operations.assertLeftAlone(open.id, tx, now);
      await this.closeUnpaid(open, actor, PaymentCloseReason.LinkRevoked, tx);
    }
    if (!link.revokedAt)
      await this.links.revoke(link, LinkRevokeReason.ByAdmin, actor, tx, now);
  }

  /** Money has come: an open payment left beside it would be taken a second time. */
  async closePaidOtherwise(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
    purpose: SubscriptionPaymentPurpose,
    actor: BillingActor,
    tx: Tx,
  ): Promise<void> {
    await this.links.revokeAll(
      subscription,
      purpose,
      LinkRevokeReason.PaidOtherwise,
      actor,
      tx,
    );
    const pending = await this.findOpen(subscription, { purpose }, tx);
    if (pending)
      await this.closeUnpaid(
        pending,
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

  private findOpen(
    { brandId }: Pick<Subscription, 'brandId'>,
    { purpose, linkId = null }: Pick<RequestedPurchase, 'purpose' | 'linkId'>,
    tx: Tx,
  ): Promise<SubscriptionPayment | null> {
    return purpose === SubscriptionPaymentPurpose.OTHER
      ? this.payments.findPendingByLink(linkId, tx)
      : this.payments.findPendingByBrand(brandId, purpose, tx);
  }

  /** A new open payment instead of the one of the same purpose. The same one online is offered again as it is. */
  private async open(
    subscription: Subscription,
    what: RequestedPurchase,
    { price, actor, provider }: RequestedBy,
    tx: Tx,
    now: Date,
    validUntil: Date | null = null,
  ): Promise<SubscriptionPayment> {
    const wanted = {
      ...what,
      countryCode: price.countryCode,
      currency: price.currency,
      amount: MoneyUtils.quantize(price.amount),
      source: provider ? PaymentSource.ONLINE : PaymentSource.MANUAL,
      providerCode: provider?.code ?? null,
      providerAccount: provider?.account ?? null,
      createdById: actor.id,
      createdByRole: actor.role,
    };
    const pending = await this.findOpen(subscription, what, tx);
    if (pending) {
      await this.operations.assertLeftAlone(pending.id, tx, now);
      if (
        provider &&
        isSamePurchase(pending, wanted) &&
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
        subscriptionId: subscription.id,
        brandId: subscription.brandId,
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
    if (provider) await this.operations.createPage(payment, provider, tx);
    else await this.tellManager(payment, actor, tx);
    return payment;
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
