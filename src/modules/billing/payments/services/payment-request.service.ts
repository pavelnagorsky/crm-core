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
import { DatabaseService } from '../../../../database/database.service.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { EventPayload } from '../../compute/event-payload.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionPaymentRequested } from '../../events/billing.events.js';
import { AiPaymentRequestInput } from '../../interfaces/ai-payment-request-input.interface.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { PaymentCancelOptions } from '../../interfaces/payment-cancel-options.interface.js';
import { PaymentRequestInput } from '../../interfaces/payment-request-input.interface.js';
import { RequestedPurchase } from '../../interfaces/requested-purchase.type.js';
import { SubscriptionPrice } from '../../interfaces/subscription-price.interface.js';
import { BillingSettingsService } from '../../settings/services/billing-settings.service.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { SubscriptionPeriodService } from '../../subscriptions/services/subscription-period.service.js';
import { SubscriptionService } from '../../subscriptions/services/subscription.service.js';
import { SubscriptionPaymentService } from './subscription-payment.service.js';

type Tx = Prisma.TransactionClient;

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
      },
      input.price,
      input.actor,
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
    { quote, actor }: AiPaymentRequestInput,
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
      },
      quote.price,
      actor,
      tx,
      now,
      quote.validUntil,
    );
  }

  /** Cancels the open request of this purpose; returns it when there was one. */
  async cancelPending(
    subscription: Pick<Subscription, 'id' | 'brandId'>,
    purpose: SubscriptionPaymentPurpose,
    actor: BillingActor,
    reason: string,
    tx: Tx,
  ): Promise<SubscriptionPayment | null> {
    const pending = await tx.subscriptionPayment.findFirst({
      where: {
        subscriptionId: subscription.id,
        purpose,
        status: SubscriptionPaymentStatus.PENDING,
      },
    });
    return pending && this.closeUnpaid(pending, actor, reason, tx);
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
          failureReason: byOwner ? 'canceled_by_owner' : 'canceled_by_admin',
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
        'brand_deleted',
        tx,
      );
  }

  /** PENDING past expiresAt → EXPIRED in one statement. Returns the expired payments. */
  async expireDue(now = new Date()): Promise<SubscriptionPayment[]> {
    const expired = await this.db.$transaction(async (tx) => {
      const rows = await tx.subscriptionPayment.updateManyAndReturn({
        where: {
          status: SubscriptionPaymentStatus.PENDING,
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

  private async closeUnpaid(
    { id, subscriptionId, brandId }: SubscriptionPayment,
    actor: BillingActor,
    reason: string,
    tx: Tx,
  ): Promise<SubscriptionPayment> {
    const canceled = await tx.subscriptionPayment.update({
      where: { id },
      data: {
        status: SubscriptionPaymentStatus.CANCELED,
        failureReason: reason,
      },
    });
    await this.events.record(
      { id: subscriptionId, brandId },
      SubscriptionEventType.PAYMENT_CANCELED,
      actor,
      { ...EventPayload.payment(canceled), reason },
      tx,
    );
    return canceled;
  }

  /** A new PENDING request instead of the open one of the same purpose. */
  private async open(
    subscription: Subscription,
    what: RequestedPurchase,
    price: SubscriptionPrice,
    actor: BillingActor,
    tx: Tx,
    now: Date,
    validUntil: Date | null = null,
  ): Promise<SubscriptionPayment> {
    const settings = await this.settings.read(tx);
    const dueAt = TimeUtils.addDaysInTz(
      now,
      settings.paymentRequestTtlDays,
      subscription.timezone,
    );
    await this.cancelPending(subscription, what.purpose, actor, 'replaced', tx);
    const payment = await tx.subscriptionPayment.create({
      data: {
        ...what,
        subscriptionId: subscription.id,
        brandId: subscription.brandId,
        countryCode: price.countryCode,
        currency: price.currency,
        amount: MoneyUtils.quantize(price.amount),
        source: PaymentSource.MANUAL,
        expiresAt: validUntil && validUntil < dueAt ? validUntil : dueAt,
        createdById: actor.id,
        createdByRole: actor.role,
      },
    });
    await this.events.record(
      subscription,
      SubscriptionEventType.PAYMENT_CREATED,
      actor,
      EventPayload.payment(payment),
      tx,
    );
    await this.publisher.publish(tx, SubscriptionPaymentRequested, {
      brandId: subscription.brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
      data: {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        purpose: what.purpose,
      },
    });
    return payment;
  }
}
