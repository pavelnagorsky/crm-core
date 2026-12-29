import { HttpException, Injectable, Logger } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  MoneyResolution,
  PaymentRefund,
  PaymentRefundAccess,
  PaymentRefundReason,
  PaymentRefundState,
  Prisma,
  SubscriptionEventType,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { TimeUtils } from '../../../../../shared/time/time.utils.js';
import { DomainEventPublisher } from '../../../../domain-events/services/domain-event-publisher.service.js';
import { EventPayload } from '../../../compute/event-payload.js';
import { BillingActors } from '../../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../../constants/subscription-subject.js';
import { PaymentCloseReason } from '../../../enums/payment-close-reason.enum.js';
import { SubscriptionPaymentRefunded } from '../../../events/billing.events.js';
import { BillingActor } from '../../../interfaces/billing-actor.interface.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionEventService } from '../../../subscriptions/services/subscription-event.service.js';
import { PaymentRequestService } from '../../services/payment-request.service.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { RefundOutcome } from '../interfaces/refund-outcome.interface.js';
import { RefundLedgerService } from './refund-ledger.service.js';
import { RefundProjectionService } from './refund-projection.service.js';

type Tx = Prisma.TransactionClient;

/** The money has gone back: puts the access in order and tells about it. The one way for every refund. */
@Injectable()
export class RefundCompletionService {
  private readonly logger = new Logger(RefundCompletionService.name);

  constructor(
    private readonly payments: SubscriptionPaymentService,
    private readonly requests: PaymentRequestService,
    private readonly ledger: RefundLedgerService,
    private readonly projections: RefundProjectionService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** The caller holds the lock of the subscription, the refund is PENDING. */
  async complete(
    subscription: SubscriptionWithPlan,
    refund: PaymentRefund,
    moved: Pick<PaymentRefund, 'finishedAt' | 'refundTransactionId'>,
    actor: BillingActor,
    tx: Tx,
    now: Date,
  ): Promise<PaymentRefund> {
    const payment = await this.payments.findById(refund.paymentId, tx);
    const outcome = await this.outcome(subscription, payment, refund, tx, now);
    await outcome.write();
    if (outcome.access !== PaymentRefundAccess.KEEP)
      await this.closeUpgrade(payment, actor, tx);
    const completed = await tx.paymentRefund.update({
      where: { id: refund.id },
      data: {
        ...moved,
        state: PaymentRefundState.SUCCEEDED,
        access: outcome.access,
        endsBefore: outcome.endsBefore,
        endsAfter: outcome.endsAfter,
      },
    });
    if (refund.reason === PaymentRefundReason.NOT_APPLIED)
      await tx.providerTransaction.update({
        where: { id: refund.transactionId! },
        data: {
          resolution: MoneyResolution.REFUNDED,
          resolvedAt: now,
          resolvedById: refund.createdById,
        },
      });
    await this.events.record(
      subscription,
      SubscriptionEventType.PAYMENT_REFUNDED,
      actor,
      {
        ...EventPayload.payment(payment),
        refundId: refund.id,
        refundedAmount: refund.amount,
        refundReason: refund.reason,
        access: outcome.access,
        endsBefore: outcome.endsBefore,
        endsAfter: outcome.endsAfter,
        ...outcome.facts,
        adminNote: refund.comment ?? undefined,
      },
      tx,
    );
    await this.publisher.publish(tx, SubscriptionPaymentRefunded, {
      brandId: subscription.brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
      data: {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        refundId: refund.id,
      },
    });
    return completed;
  }

  /** Open payments for a bigger pack were priced by the months as they were before. */
  private async closeUpgrade(
    { brandId, purpose }: SubscriptionPayment,
    actor: BillingActor,
    tx: Tx,
  ): Promise<void> {
    if (purpose !== SubscriptionPaymentPurpose.AI_CLIENT_BOOKING) return;
    const open = await this.payments.findAllPending({ brandId, purpose }, tx);
    for (const payment of open)
      if (payment.addonKind === AiAddonPaymentKind.UPGRADE)
        await this.requests.closeUnpaid(
          payment,
          actor,
          PaymentCloseReason.TermsChanged,
          tx,
        );
  }

  /** Counted anew: while the money was on its way the subscription may have changed. */
  private async outcome(
    subscription: SubscriptionWithPlan,
    payment: SubscriptionPayment,
    refund: PaymentRefund,
    tx: Tx,
    now: Date,
  ): Promise<RefundOutcome> {
    const [untouched] = RefundProjectionService.moneyOnly(payment.amount, {
      refunded: refund.amount,
    }).outcomes;
    if (refund.reason === PaymentRefundReason.NOT_APPLIED) return untouched;
    const { refunded } = await this.ledger.moneyOf(payment.id, tx);
    try {
      const { outcomes } = await this.projections.project(
        subscription,
        payment,
        {
          reason: refund.reason,
          letterAt: TimeUtils.zonedDateStart(
            refund.requestedOn.toISOString().slice(0, 10),
            subscription.timezone,
          ),
          refunded,
          now,
        },
        tx,
      );
      return (
        outcomes.find(({ access }) => access === refund.access) ?? untouched
      );
    } catch (error) {
      if (!(error instanceof HttpException)) throw error;
      // The money is gone whatever our rules say now.
      this.logger.error(
        `refund ${refund.id}: the access is left as it is, ${error.message}`,
      );
      return untouched;
    }
  }
}
