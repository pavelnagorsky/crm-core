import { Injectable } from '@nestjs/common';
import {
  Prisma,
  SubscriptionEventType,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { EventPayload } from '../../compute/event-payload.js';
import { PaymentTermsResolver } from '../../compute/payment-terms.resolver.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionPaymentReceived } from '../../events/billing.events.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { PaidMoney } from '../../interfaces/paid-money.interface.js';
import { PaymentToApply } from '../../interfaces/payment-to-apply.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { CONFIRMABLE_STATUSES } from '../../rules/payment-acceptance.rules.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { AiPaymentApplicationService } from './ai-payment-application.service.js';
import { PaymentApplicationService } from './payment-application.service.js';
import { PaymentRequestService } from './payment-request.service.js';

type Tx = Prisma.TransactionClient;

/** Makes a stored payment PAID and gives what it is for: the one way for «Оплачено» and for money taken online. */
@Injectable()
export class PaymentCompletionService {
  constructor(
    private readonly application: PaymentApplicationService,
    private readonly aiApplication: AiPaymentApplicationService,
    private readonly requests: PaymentRequestService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** The caller holds the lock of the subscription and has checked that the money fits. */
  async complete(
    subscription: SubscriptionWithPlan,
    payment: SubscriptionPayment,
    money: PaidMoney,
    actor: BillingActor,
    tx: Tx,
    now: Date,
  ): Promise<SubscriptionPayment> {
    const persist = (
      period?: Parameters<PaymentToApply['persist']>[0],
    ): Promise<SubscriptionPayment> =>
      tx.subscriptionPayment.update({
        where: { id: payment.id, status: { in: CONFIRMABLE_STATUSES } },
        data: {
          ...period,
          status: SubscriptionPaymentStatus.PAID,
          paidAt: money.paidAt,
          confirmedAt: now,
          method: money.method,
          reference: money.reference ?? undefined,
          adminNote: money.adminNote ?? undefined,
          confirmedById: actor.id,
          failureReason: null,
        },
      });
    switch (payment.purpose) {
      case SubscriptionPaymentPurpose.PLAN: {
        const terms = PaymentTermsResolver.ofPlan(payment, money.paidAt);
        const pending = { terms, persist };
        return this.application.apply(subscription, pending, actor, tx, now);
      }
      case SubscriptionPaymentPurpose.AI_CLIENT_BOOKING: {
        const terms = PaymentTermsResolver.ofAi(payment, money.paidAt);
        const pending = { terms, persist };
        return this.aiApplication.apply(subscription, pending, actor, tx, now);
      }
      case SubscriptionPaymentPurpose.OTHER:
        return this.serve(subscription, await persist(), actor, tx);
    }
  }

  /** A service of ours has no term: the money is all there is to it. */
  private async serve(
    subscription: SubscriptionWithPlan,
    payment: SubscriptionPayment,
    actor: BillingActor,
    tx: Tx,
  ): Promise<SubscriptionPayment> {
    await this.requests.closePaidOtherwise(payment, actor, tx);
    await this.events.record(
      subscription,
      SubscriptionEventType.PAYMENT_APPLIED,
      actor,
      { ...EventPayload.payment(payment), paidAt: payment.paidAt },
      tx,
    );
    await this.publisher.publish(tx, SubscriptionPaymentReceived, {
      brandId: subscription.brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
      data: {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        complimentary: false,
        purpose: payment.purpose,
      },
    });
    return payment;
  }
}
