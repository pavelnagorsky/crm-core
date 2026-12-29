import { Injectable } from '@nestjs/common';
import {
  AiFeature,
  NotAppliedReason,
  Prisma,
  SubscriptionEventType,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { ACTIVE_BRAND_WHERE } from '../../../../../shared/database/fragments/active-business.where.js';
import { SubscriptionWithPlan } from '../../../interfaces/subscription-with-plan.interface.js';
import { isRequestPlanAgreed } from '../../../rules/payment-acceptance.rules.js';
import { RECEIVED_PAYMENT_WHERE } from '../../../rules/platform-money.rules.js';
import { SubscriptionPaymentService } from '../../services/subscription-payment.service.js';
import { IncomingMoney } from '../interfaces/incoming-money.type.js';

type Tx = Prisma.TransactionClient;

/** Changes after which an old price means nothing. */
const TERMS_EVENTS: SubscriptionEventType[] = [
  SubscriptionEventType.CUSTOM_TERMS_CHANGED,
  SubscriptionEventType.COUNTRY_CHANGED,
];

/**
 * Whether money may buy what its payment is for. Asked before a provider takes the money and again when the money has
 * come: a provider that does not ask first must not change the outcome.
 */
@Injectable()
export class MoneyAcceptanceService {
  constructor(private readonly payments: SubscriptionPaymentService) {}

  /** Null: it may. The caller holds the lock of the subscription. */
  async refusal(
    subscription: SubscriptionWithPlan,
    paymentId: string,
    expectsTest: boolean,
    money: IncomingMoney,
    tx: Tx,
  ): Promise<NotAppliedReason | null> {
    const payment = await this.payments.findWithPlan(paymentId, tx);
    if (money.isTest !== expectsTest) return NotAppliedReason.TEST_MODE;
    if (!money.amount.eq(payment.amount) || money.currency !== payment.currency)
      return NotAppliedReason.MISMATCH;
    if (await this.isBrandDeleted(subscription.brandId, tx))
      return NotAppliedReason.BRAND_DELETED;
    if (payment.status === SubscriptionPaymentStatus.PAID)
      return NotAppliedReason.SECOND_PAYMENT;
    // What changes the terms closes the open payment, so an open one is always up to date.
    if (payment.status !== SubscriptionPaymentStatus.PENDING) {
      const outdated = await this.outdated(payment, tx);
      if (outdated) return outdated;
    }
    if (!isRequestPlanAgreed(payment, subscription))
      return NotAppliedReason.TERMS_CHANGED;
    if (
      payment.purpose === SubscriptionPaymentPurpose.AI_CLIENT_BOOKING &&
      (await this.isAiOff(subscription.brandId, tx))
    )
      return NotAppliedReason.AI_OFF;
    return null;
  }

  private async outdated(
    { id, subscriptionId, purpose, createdAt }: SubscriptionPayment,
    tx: Tx,
  ): Promise<NotAppliedReason | null> {
    const paidSince = await tx.subscriptionPayment.count({
      where: {
        ...RECEIVED_PAYMENT_WHERE,
        id: { not: id },
        subscriptionId,
        purpose,
        confirmedAt: { gte: createdAt },
      },
    });
    if (paidSince) return NotAppliedReason.SUPERSEDED;
    if (purpose !== SubscriptionPaymentPurpose.PLAN) return null;
    const changes = await tx.subscriptionEvent.findMany({
      where: {
        subscriptionId,
        createdAt: { gte: createdAt },
        type: { in: [SubscriptionEventType.PLAN_CHANGED, ...TERMS_EVENTS] },
      },
      select: { type: true },
    });
    if (!changes.length) return null;
    return changes.some(({ type }) => TERMS_EVENTS.includes(type))
      ? NotAppliedReason.TERMS_CHANGED
      : NotAppliedReason.SUPERSEDED;
  }

  private async isBrandDeleted(brandId: string, tx: Tx): Promise<boolean> {
    return !(await tx.subscription.count({
      where: { brandId, brand: ACTIVE_BRAND_WHERE },
    }));
  }

  private async isAiOff(brandId: string, tx: Tx): Promise<boolean> {
    const addon = await tx.aiAddon.findUnique({
      where: {
        brandId_feature: { brandId, feature: AiFeature.CLIENT_BOOKING },
      },
      select: { disabledAt: true },
    });
    return !!addon?.disabledAt;
  }
}
