import { Injectable } from '@nestjs/common';
import {
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentProvider,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionPaymentReceived } from '../../events/billing.events.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { ComplimentaryLength } from '../../interfaces/complimentary-length.type.js';
import { PaymentToApply } from '../../interfaces/payment-to-apply.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionPeriodService } from '../../subscriptions/services/subscription-period.service.js';
import { PaymentRequestService } from './payment-request.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Makes a payment for the plan PAID on the locked subscription: projects the period it buys, writes the row
 * PAID with that period, closes another open payment, moves the subscription and publishes
 * `billing.payment-received`, all in the same transaction.
 */
@Injectable()
export class PaymentApplicationService {
  constructor(
    private readonly periods: SubscriptionPeriodService,
    private readonly requests: PaymentRequestService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async apply(
    subscription: SubscriptionWithPlan,
    pending: PaymentToApply,
    actor: BillingActor,
    tx: Tx,
    now: Date,
    complimentary?: ComplimentaryLength,
  ): Promise<SubscriptionPayment> {
    const projection = await this.periods.project(
      subscription,
      pending.terms,
      tx,
      now,
      complimentary,
    );
    const { periodStart, periodEnd } = projection.period;
    const payment = await pending.persist({ periodStart, periodEnd });
    // Money has come: an open payment left beside it would be taken a second time.
    if (payment.provider !== SubscriptionPaymentProvider.COMPLIMENTARY)
      await this.requests.cancelPending(
        subscription,
        SubscriptionPaymentPurpose.PLAN,
        actor,
        'paid_otherwise',
        tx,
      );
    await this.periods.applyPayment(
      subscription,
      payment,
      projection,
      actor,
      tx,
      complimentary,
    );
    await this.publisher.publish(tx, SubscriptionPaymentReceived, {
      brandId: subscription.brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
      data: {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        complimentary:
          payment.provider === SubscriptionPaymentProvider.COMPLIMENTARY,
        purpose: SubscriptionPaymentPurpose.PLAN,
      },
    });
    return payment;
  }
}
