import { HttpStatus } from '@nestjs/common';
import {
  BillingPlan,
  BillingPlanPricingMode,
  SubscriptionPayment,
  SubscriptionPaymentPurpose,
  SubscriptionPaymentStatus,
} from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BillingPeriodCalculator } from '../compute/billing-period.calculator.js';
import { PaymentReference } from '../compute/payment-reference.js';
import { PAYMENT_DATE_FUTURE_TOLERANCE_MS } from '../constants/payment-date-tolerance.js';
import { SubscriptionWithPlan } from '../interfaces/subscription-with-plan.interface.js';

/** A payment in one of these may still become PAID (plan section 4.2). */
export const CONFIRMABLE_STATUSES: SubscriptionPaymentStatus[] = [
  SubscriptionPaymentStatus.PENDING,
  SubscriptionPaymentStatus.CANCELED,
  SubscriptionPaymentStatus.EXPIRED,
  SubscriptionPaymentStatus.FAILED,
];

export function assertPaidByNow(paidAt: Date, now: Date): void {
  if (paidAt.getTime() > now.getTime() + PAYMENT_DATE_FUTURE_TOLERANCE_MS)
    throw dateInvalid();
}

/** Not in the future and not before the day of the request. */
export function assertPaidAfterRequest(
  paidAt: Date,
  requestedAt: Date,
  timezone: string,
  now: Date,
): void {
  assertPaidByNow(paidAt, now);
  if (paidAt < BillingPeriodCalculator.dayStart(requestedAt, timezone))
    throw dateInvalid();
}

/** The price and the limits of «Сеть» are agreed first, by assigning the plan. */
export function assertPlanAgreed(
  plan: Pick<BillingPlan, 'id' | 'pricingMode'>,
  subscription: Pick<SubscriptionWithPlan, 'planId'>,
): void {
  if (
    plan.pricingMode === BillingPlanPricingMode.CUSTOM &&
    plan.id !== subscription.planId
  )
    throw planNotAvailable();
}

type RequestedPlan = Pick<SubscriptionPayment, 'purpose' | 'planId'> & {
  plan: Pick<BillingPlan, 'pricingMode'> | null;
};

/**
 * The terms of «Сеть» are agreed by hand: an old request must neither erase them nor bring the plan back without them.
 */
export function isRequestPlanAgreed(
  request: RequestedPlan,
  subscription: Pick<SubscriptionWithPlan, 'planId' | 'plan'>,
): boolean {
  return (
    request.purpose !== SubscriptionPaymentPurpose.PLAN ||
    request.planId === subscription.planId ||
    [request.plan, subscription.plan].every(
      (plan) => plan?.pricingMode !== BillingPlanPricingMode.CUSTOM,
    )
  );
}

export function assertRequestPlanAgreed(
  request: RequestedPlan,
  subscription: Pick<SubscriptionWithPlan, 'planId' | 'plan'>,
): void {
  if (!isRequestPlanAgreed(request, subscription)) throw planNotAvailable();
}

export function notConfirmable({
  status,
  source,
}: Pick<SubscriptionPayment, 'status' | 'source'>): AppException {
  return new AppException(
    ErrorCode.SUBSCRIPTION_PAYMENT_NOT_CONFIRMABLE,
    HttpStatus.CONFLICT,
    { status, source },
  );
}

/** The business asked to pay for the same: the administrator confirms the request or closes it by a payment apart. */
export function paymentPending(payment: SubscriptionPayment): AppException {
  return new AppException(
    ErrorCode.SUBSCRIPTION_PAYMENT_PENDING,
    HttpStatus.CONFLICT,
    {
      paymentId: payment.id,
      displayNumber: PaymentReference.format(payment.number),
      status: payment.status,
      source: payment.source,
      expiresAt: payment.expiresAt,
      amount: MoneyUtils.format(payment.amount),
      currency: payment.currency,
    },
  );
}

function planNotAvailable(): AppException {
  return new AppException(
    ErrorCode.BILLING_PLAN_NOT_AVAILABLE,
    HttpStatus.CONFLICT,
  );
}

function dateInvalid(): AppException {
  return new AppException(
    ErrorCode.SUBSCRIPTION_PAYMENT_DATE_INVALID,
    HttpStatus.BAD_REQUEST,
  );
}
