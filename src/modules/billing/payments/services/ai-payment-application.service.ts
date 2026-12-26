import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  AiFeature,
  BillingPeriod,
  Prisma,
  SubscriptionEventType,
  SubscriptionPayment,
} from '@prisma/client';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiAddonTermCalculator } from '../../compute/ai-addon-term.calculator.js';
import { BillingPeriodCalculator } from '../../compute/billing-period.calculator.js';
import { EventPayload } from '../../compute/event-payload.js';
import { AI_FEATURES } from '../../constants/ai-features.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionPaymentReceived } from '../../events/billing.events.js';
import { AiAddonMonth } from '../../interfaces/ai-addon-month.interface.js';
import { AiAddonTerms } from '../../interfaces/ai-addon-terms.interface.js';
import { AiPaymentTerms } from '../../interfaces/ai-payment-terms.interface.js';
import { AiPaymentToApply } from '../../interfaces/ai-payment-to-apply.interface.js';
import { BillingActor } from '../../interfaces/billing-actor.interface.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionEventService } from '../../subscriptions/services/subscription-event.service.js';
import { PaymentRequestService } from './payment-request.service.js';

type Tx = Prisma.TransactionClient;

const FEATURE = AiFeature.CLIENT_BOOKING;

/**
 * Makes a payment for the AI PAID on the locked subscription: adds its months or gives the paid ones a bigger pack. The
 * plan, its term and its grace days are not touched.
 */
@Injectable()
export class AiPaymentApplicationService {
  constructor(
    private readonly addons: AiAddonService,
    private readonly requests: PaymentRequestService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  async apply(
    subscription: SubscriptionWithPlan,
    { terms: bought, persist }: AiPaymentToApply,
    actor: BillingActor,
    tx: Tx,
    now: Date,
  ): Promise<SubscriptionPayment> {
    const terms = await this.addons.termsOf(subscription, FEATURE, tx, now);
    const payment =
      bought.kind === AiAddonPaymentKind.UPGRADE
        ? await this.upgrade(terms, bought, persist, tx, now)
        : await this.addMonths(terms, bought, persist, tx, now);
    // Money has come: an open request left beside it would be taken a second time.
    await this.requests.cancelPending(
      subscription,
      AI_FEATURES[FEATURE].purpose,
      actor,
      'paid_otherwise',
      tx,
    );
    await this.events.record(
      subscription,
      SubscriptionEventType.PAYMENT_APPLIED,
      actor,
      {
        ...EventPayload.payment(payment),
        paidAt: payment.paidAt,
        periodStart: payment.periodStart,
        periodEnd: payment.periodEnd,
      },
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

  private async addMonths(
    terms: AiAddonTerms,
    { dialogs, billingPeriod, paidAt }: AiPaymentTerms,
    persist: AiPaymentToApply['persist'],
    tx: Tx,
    now: Date,
  ): Promise<SubscriptionPayment> {
    const months = AiAddonTermCalculator.months(
      AiAddonTermCalculator.nextStart(terms, paidAt, now),
      BillingPeriodCalculator.months(billingPeriod ?? BillingPeriod.MONTH),
      terms,
    );
    const payment = await persist(boundsOf(months));
    await tx.aiAddonPeriod.createMany({
      data: months.map((month) => ({
        ...month,
        brandId: terms.subscription.brandId,
        feature: FEATURE,
        dialogs,
        paymentId: payment.id,
      })),
    });
    return payment;
  }

  /** The dates and what is used stay: 150 of 150 becomes 150 of 500. */
  private async upgrade(
    terms: AiAddonTerms,
    { dialogs, monthIds }: AiPaymentTerms,
    persist: AiPaymentToApply['persist'],
    tx: Tx,
    now: Date,
  ): Promise<SubscriptionPayment> {
    const months = AiAddonTermCalculator.remaining(terms, now).filter(
      (month) => monthIds.includes(month.id) && month.dialogs < dialogs,
    );
    // The amount was counted for all of them.
    if (!months.length || months.length !== monthIds.length)
      throw new AppException(
        ErrorCode.AI_UPGRADE_OUTDATED,
        HttpStatus.CONFLICT,
      );
    const payment = await persist(boundsOf(months));
    await tx.aiAddonPeriod.updateMany({
      where: { id: { in: months.map(({ id }) => id) } },
      data: { dialogs },
    });
    return payment;
  }
}

function boundsOf(months: Pick<AiAddonMonth, 'startsAt' | 'endsAt'>[]) {
  return { periodStart: months[0].startsAt, periodEnd: months.at(-1)!.endsAt };
}
