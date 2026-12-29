import {
  BillingPeriod,
  BillingPlanPricingMode,
  PlatformAttentionReason as Reason,
  PlatformBusinessStage as Stage,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { SubscriptionState } from '../../billing/enums/subscription-state.enum.js';
import { BrandSubscriptionState } from '../../billing/interfaces/brand-subscription-state.interface.js';
import { OpenPayment } from '../../billing/interfaces/open-payment.interface.js';
import { PlatformBusinessRow } from '../../platform-businesses/interfaces/platform-business-row.interface.js';
import {
  ACCESS_ENDING_DAYS,
  LONG_ACCESS_ENDING_DAYS,
  NEEDS_NETWORK_DAYS,
  NEWCOMER_DAYS,
  NO_BOOKINGS_AFTER_DAYS,
  NOT_LAUNCHED_AFTER_DAYS,
  PAYMENT_WAITING_AFTER_DAYS,
} from '../constants/attention.constants.js';
import { AttentionSignal } from '../interfaces/attention-signal.interface.js';

const DAY_MS = 86_400_000;
const daysSince = (date: Date, now: Date) =>
  (now.getTime() - date.getTime()) / DAY_MS;
const isNewcomer = (date: Date, afterDays: number, now: Date) => {
  const days = daysSince(date, now);
  return days >= afterDays && days <= NEWCOMER_DAYS;
};

export function paymentSignals(
  business: PlatformBusinessRow,
  payments: readonly OpenPayment[],
  now: Date,
): AttentionSignal[] {
  return payments.flatMap((payment) => {
    const { status, detailsSentAt, createdAt, expiresAt } = payment;
    const signal = (reason: Reason, dueAt: Date) => ({
      ...signalOf(business, reason, payment.id, dueAt),
      payment,
    });
    if (status === SubscriptionPaymentStatus.EXPIRED)
      return [signal(Reason.PAYMENT_OVERDUE, expiresAt ?? createdAt)];
    if (!detailsSentAt) return [signal(Reason.PAYMENT_REQUESTED, createdAt)];
    return daysSince(detailsSentAt, now) >= PAYMENT_WAITING_AFTER_DAYS
      ? [signal(Reason.PAYMENT_WAITING, detailsSentAt)]
      : [];
  });
}

/** The request for «Сеть», the end of access and the plan that does not fit. */
export function subscriptionSignals(
  business: PlatformBusinessRow,
): AttentionSignal[] {
  const { subscription } = business;
  if (!subscription || subscription.state === SubscriptionState.SUSPENDED)
    return [];
  const { state, accessEndsAt, daysLeft, customPlanRequestedAt } = subscription;
  const signals: AttentionSignal[] = [];
  const add = (reason: Reason, marker: string, dueAt: Date) =>
    signals.push(signalOf(business, reason, marker, dueAt));
  const end = accessEndsAt.toISOString();

  if (customPlanRequestedAt)
    add(
      Reason.NETWORK_REQUESTED,
      customPlanRequestedAt.toISOString(),
      customPlanRequestedAt,
    );
  const isOpen =
    state === SubscriptionState.TRIAL || state === SubscriptionState.ACTIVE;
  if (
    isOpen &&
    !subscription.isRenewalExpected &&
    daysLeft !== null &&
    daysLeft <= endingDays(subscription)
  )
    add(Reason.ACCESS_ENDING, end, accessEndsAt);
  if (
    (state === SubscriptionState.PAST_DUE && !subscription.isRenewalExpected) ||
    state === SubscriptionState.EXPIRED
  )
    add(Reason.ACCESS_ENDED, end, accessEndsAt);
  if (
    state === SubscriptionState.TRIAL &&
    subscription.needsCustomPlan &&
    !customPlanRequestedAt &&
    daysLeft !== null &&
    daysLeft <= NEEDS_NETWORK_DAYS
  )
    add(Reason.NEEDS_NETWORK, end, accessEndsAt);
  if (subscription.overLimit)
    add(
      Reason.OVER_LIMIT,
      subscription.plan?.id ?? 'no-plan',
      subscription.createdAt,
    );
  return signals;
}

/** A newcomer who got stuck and a business that stopped working. */
export function stageSignals(
  business: PlatformBusinessRow,
  now: Date,
): AttentionSignal[] {
  const { stage, activity, createdAt, subscription } = business;
  if (subscription?.state === SubscriptionState.SUSPENDED) return [];
  const signal = (reason: Reason, since: Date) => [
    signalOf(business, reason, since.toISOString(), since),
  ];
  if (stage === Stage.QUIET && activity)
    return signal(Reason.QUIET, activity.stageSince);
  if (
    stage === Stage.NOT_LAUNCHED &&
    isNewcomer(createdAt, NOT_LAUNCHED_AFTER_DAYS, now)
  )
    return signal(Reason.NOT_LAUNCHED, createdAt);
  if (
    stage === Stage.STARTING &&
    activity?.launchedAt &&
    !activity.firstActivityAt &&
    isNewcomer(activity.launchedAt, NO_BOOKINGS_AFTER_DAYS, now)
  )
    return signal(Reason.NO_BOOKINGS, activity.launchedAt);
  return [];
}

function signalOf(
  business: PlatformBusinessRow,
  reason: Reason,
  marker: string,
  dueAt: Date,
): AttentionSignal {
  return {
    reason,
    subjectId: business.id,
    business,
    user: null,
    marker,
    dueAt,
  };
}

function endingDays({
  billingPeriod,
  plan,
}: Pick<BrandSubscriptionState, 'billingPeriod' | 'plan'>): number {
  return billingPeriod === BillingPeriod.YEAR ||
    plan?.pricingMode === BillingPlanPricingMode.CUSTOM
    ? LONG_ACCESS_ENDING_DAYS
    : ACCESS_ENDING_DAYS;
}
