import { SubscriptionPaymentStatus } from '@prisma/client';
import { PaymentCloseReason } from '../enums/payment-close-reason.enum.js';
import { PaymentLinkState } from '../enums/payment-link-state.enum.js';
import { PaymentLinkWithPayments } from '../interfaces/payment-link-with-payments.interface.js';

/** Money that has come says more than the dates: a link is paid once, whatever becomes of it later. */
export function paymentLinkState(
  { payments, revokedAt, expiresAt }: PaymentLinkWithPayments,
  now: Date,
): PaymentLinkState {
  if (payments.some(({ status }) => status === SubscriptionPaymentStatus.PAID))
    return PaymentLinkState.PAID;
  if (
    payments.some(
      ({ failureReason }) =>
        failureReason === (PaymentCloseReason.MoneyNotApplied as string),
    )
  )
    return PaymentLinkState.HELD;
  if (revokedAt) return PaymentLinkState.REVOKED;
  return expiresAt > now ? PaymentLinkState.ACTIVE : PaymentLinkState.EXPIRED;
}
