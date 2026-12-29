import {
  NotAppliedReason,
  RenewalStopReason,
  SubscriptionNoticeKind,
  SubscriptionPaymentPurpose,
} from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * A subscription reminder became due: the trial or the paid period of the plan or of the AI is ending,
 * access got limited or ended. Brand-wide (`brandId`, no location), actor SYSTEM. Published in the transaction that
 * records the notice; the owners' email and the bell are its subscribers.
 */
export const SubscriptionNoticeDue = defineDomainEvent<{
  subscriptionId: string;
  kind: SubscriptionNoticeKind;
  /** End of the trial or the paid period, or when access ends; ISO. */
  endsAt: string | null;
  /** Days before `endsAt`; 0 for ACCESS_ENDED and ACCESS_LIMITED. */
  daysBefore: number;
}>('billing.subscription-notice-due');

/**
 * The owner asked to pay for the plan or the AI. Actor is the owner. Published in the transaction
 * that creates the payment request.
 */
export const SubscriptionPaymentRequested = defineDomainEvent<{
  subscriptionId: string;
  paymentId: string;
  purpose: SubscriptionPaymentPurpose;
}>('billing.payment-requested');

/**
 * A paid payment was applied to the subscription and bought a period: confirmed by the admin or
 * the provider, recorded by hand, or a complimentary extension (`complimentary: true`).
 * Published in the transaction that applies it.
 */
export const SubscriptionPaymentReceived = defineDomainEvent<{
  subscriptionId: string;
  paymentId: string;
  complimentary: boolean;
  purpose: SubscriptionPaymentPurpose;
}>('billing.payment-received');

/**
 * Money came online and bought nothing: an administrator returns it or applies it by hand. Actor is the provider.
 * Published in the transaction that decides so.
 */
export const SubscriptionPaymentNotApplied = defineDomainEvent<{
  subscriptionId: string;
  paymentId: string;
  /** Of ours, ProviderTransaction. */
  transactionId: string;
  reason: NotAppliedReason;
}>('billing.payment-not-applied');

/**
 * The cardholder disputes a payment in their bank, or money went back past us, in the cabinet of the provider. Actor is
 * the provider. Published in the transaction that records it.
 */
export const SubscriptionPaymentReversed = defineDomainEvent<{
  subscriptionId: string;
  paymentId: string;
  transactionId: string;
}>('billing.payment-reversed');

/**
 * Money went back to the client, by us or written down by an administrator; what it had bought is in order already.
 * Actor is the admin. Published in the transaction that ends the refund.
 */
export const SubscriptionPaymentRefunded = defineDomainEvent<{
  subscriptionId: string;
  paymentId: string;
  /** PaymentRefund. */
  refundId: string;
}>('billing.payment-refunded');

/**
 * Auto-renewal ended without the owner asking for it: a dispute, a refund, another owner, a deleted business, a payment
 * for something else, or an administrator. Published in the transaction that switches it off.
 */
export const SubscriptionRenewalStopped = defineDomainEvent<{
  subscriptionId: string;
  purposes: SubscriptionPaymentPurpose[];
  reason: RenewalStopReason;
  /** Whose card it was: they may be no owner any more. */
  cardUserId: string | null;
}>('billing.auto-renewal-stopped');

/**
 * The platform admin made the trial longer, for one business or for many at once. Actor is the admin.
 * Published in the transaction that moves the end.
 */
export const SubscriptionTrialExtended = defineDomainEvent<{
  subscriptionId: string;
  /** The new end; ISO. */
  trialEndsAt: string;
}>('billing.trial-extended');

/**
 * The platform admin set or changed the own price of a business on the «Сеть» plan: the owner may pay now. Actor is the
 * admin. Published in the transaction that writes the terms.
 */
export const SubscriptionPriceAgreed = defineDomainEvent<{
  subscriptionId: string;
}>('billing.price-agreed');

/**
 * The owner asked for the «Сеть» plan (a new request, not a repeat of an open one). Actor is the
 * owner. Published in the transaction that opens the request; the platform admin address gets it.
 */
export const SubscriptionCustomPlanRequested = defineDomainEvent<{
  subscriptionId: string;
  comment: string | null;
}>('billing.custom-plan-requested');
