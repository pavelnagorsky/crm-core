import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AiAddonPaymentKind,
  AiFeature,
  BillingPeriod,
  Prisma,
  SubscriptionEventType,
  SubscriptionPayment,
} from '@prisma/client';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { AppException } from '../../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../../shared/validation/error-codes.enum.js';
import { DomainEventPublisher } from '../../../domain-events/services/domain-event-publisher.service.js';
import { AiAddonService } from '../../addons/services/ai-addon.service.js';
import { AiPackService } from '../../addons/services/ai-pack.service.js';
import { AiAddonTermCalculator } from '../../compute/ai-addon-term.calculator.js';
import { AiPackOfferResolver } from '../../compute/ai-pack-offer.resolver.js';
import { AiPackQuoteCalculator } from '../../compute/ai-pack-quote.calculator.js';
import { BillingPeriodCalculator } from '../../compute/billing-period.calculator.js';
import { EventPayload } from '../../compute/event-payload.js';
import { AI_FEATURES } from '../../constants/ai-features.js';
import { BillingActors } from '../../constants/billing-actors.js';
import { SUBSCRIPTION_SUBJECT } from '../../constants/subscription-subject.js';
import { SubscriptionPaymentReceived } from '../../events/billing.events.js';
import { AdminAiPaymentInput } from '../../interfaces/admin-ai-payment-input.interface.js';
import { AiAddonMonth } from '../../interfaces/ai-addon-month.interface.js';
import { AiAddonTerms } from '../../interfaces/ai-addon-terms.interface.js';
import { AiPaymentProjection } from '../../interfaces/ai-payment-projection.interface.js';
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
    private readonly packs: AiPackService,
    private readonly requests: PaymentRequestService,
    private readonly events: SubscriptionEventService,
    private readonly publisher: DomainEventPublisher,
  ) {}

  /** What the terms mean for this business now, without writing. The payment itself goes through the same. */
  async project(
    subscription: SubscriptionWithPlan,
    bought: AiPaymentTerms,
    tx: Tx,
    now: Date,
  ): Promise<AiPaymentProjection> {
    const terms = await this.addons.termsOf(subscription, FEATURE, tx, now);
    return {
      months:
        bought.kind === AiAddonPaymentKind.UPGRADE
          ? upgradedMonths(terms, bought, now)
          : newMonths(terms, bought, now),
    };
  }

  /** The terms of a payment entered by hand: a bigger pack goes to every month that has a smaller one. */
  async termsByHand(
    subscription: SubscriptionWithPlan,
    {
      kind,
      dialogs,
      billingPeriod,
      paidAt,
    }: Pick<
      AdminAiPaymentInput,
      'kind' | 'dialogs' | 'billingPeriod' | 'paidAt'
    >,
    tx: Tx,
    now: Date,
  ): Promise<AiPaymentTerms> {
    if (kind !== AiAddonPaymentKind.UPGRADE)
      return { kind, dialogs, billingPeriod, monthIds: [], paidAt };
    const terms = await this.addons.termsOf(subscription, FEATURE, tx, now);
    const months = AiPackQuoteCalculator.upgradable(terms, dialogs, now);
    return {
      kind,
      dialogs,
      billingPeriod: null,
      monthIds: months.map(({ id }) => id),
      paidAt,
    };
  }

  async apply(
    subscription: SubscriptionWithPlan,
    { terms: bought, persist }: AiPaymentToApply,
    actor: BillingActor,
    tx: Tx,
    now: Date,
  ): Promise<SubscriptionPayment> {
    const terms = await this.addons.termsOf(subscription, FEATURE, tx, now);
    const packs = await this.packs.findAll(tx);
    const upgraded =
      bought.kind === AiAddonPaymentKind.UPGRADE
        ? upgradedMonths(terms, bought, now)
        : null;
    const months = upgraded ?? newMonths(terms, bought, now);
    const payment = await persist({
      periodStart: months[0].startsAt,
      periodEnd: months.at(-1)!.endsAt,
    });
    if (upgraded) {
      // The dates and what is used stay: 150 of 150 becomes 150 of 500.
      await tx.aiAddonPeriod.updateMany({
        where: { id: { in: bought.monthIds } },
        data: { dialogs: bought.dialogs },
      });
      const upgradedFrom = AiPackQuoteCalculator.shares(
        terms,
        packs,
        bought.dialogs,
        upgraded,
        payment.amount,
      );
      await tx.subscriptionPayment.update({
        where: { id: payment.id },
        data: {
          upgradedFrom: upgradedFrom as unknown as Prisma.InputJsonValue,
        },
      });
    } else {
      const monthlyPrice =
        bought.billingPeriod === BillingPeriod.YEAR
          ? (AiPackOfferResolver.find(packs, terms, bought.dialogs)?.month ??
            MoneyUtils.quantize(payment.amount.div(12)))
          : payment.amount;
      await tx.aiAddonPeriod.createMany({
        data: months.map(({ startsAt, endsAt }) => ({
          startsAt,
          endsAt,
          brandId: subscription.brandId,
          feature: FEATURE,
          dialogs: bought.dialogs,
          monthlyPrice,
          paymentId: payment.id,
        })),
      });
    }
    await this.requests.closePaidOtherwise(
      subscription,
      AI_FEATURES[FEATURE].purpose,
      actor,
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
}

function newMonths(
  terms: AiAddonTerms,
  { billingPeriod, paidAt }: AiPaymentTerms,
  now: Date,
): AiPaymentProjection['months'] {
  return AiAddonTermCalculator.months(
    AiAddonTermCalculator.nextStart(terms, paidAt, now),
    BillingPeriodCalculator.months(billingPeriod ?? BillingPeriod.MONTH),
    terms,
  );
}

function upgradedMonths(
  terms: AiAddonTerms,
  { dialogs, monthIds, paidAt }: AiPaymentTerms,
  now: Date,
): AiAddonMonth[] {
  // A month may end between the payment and the news about it.
  const at = paidAt < now ? paidAt : now;
  const months = AiAddonTermCalculator.remaining(terms, at).filter(
    (month) => monthIds.includes(month.id) && month.dialogs < dialogs,
  );
  // The amount was counted for all of them.
  if (!months.length || months.length !== monthIds.length)
    throw new AppException(ErrorCode.AI_UPGRADE_OUTDATED, HttpStatus.CONFLICT);
  return months;
}
