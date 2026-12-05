import { Injectable } from '@nestjs/common';
import {
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentProvider,
} from '@prisma/client';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionPaymentReceived } from '../../events/billing.events.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { ComplimentaryLength } from '../../interfaces/complimentary-length.type.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionPeriodService } from '../../subscriptions/services/subscription-period.service.js';

type Tx = Prisma.TransactionClient;

/**
 * Applies a PAID payment to the locked subscription, stamps the period it bought and publishes
 * `billing.payment-received` in the same transaction.
 */
@Injectable()
export class PaymentApplicationService {
  constructor(
    private readonly periods: SubscriptionPeriodService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async apply(
    subscription: SubscriptionWithPlan,
    payment: SubscriptionPayment,
    actor: BillingActor,
    tx: Tx,
    now: Date,
    complimentary?: ComplimentaryLength,
  ): Promise<SubscriptionPayment> {
    const period = await this.periods.applyPayment(
      subscription,
      payment,
      actor,
      tx,
      now,
      complimentary,
    );
    const applied = await tx.subscriptionPayment.update({
      where: { id: payment.id },
      data: { periodStart: period.periodStart, periodEnd: period.periodEnd },
    });
    await this.publisher.publish(tx, SubscriptionPaymentReceived, {
      brandId: subscription.brandId,
      actor: BillingActors.audit(actor),
      subject: { type: SUBSCRIPTION_SUBJECT, id: subscription.id },
      data: {
        subscriptionId: subscription.id,
        paymentId: payment.id,
        complimentary:
          payment.provider === SubscriptionPaymentProvider.COMPLIMENTARY,
      },
    });
    return applied;
  }
}
