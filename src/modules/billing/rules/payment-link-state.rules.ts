import { SubscriptionPaymentStatus } from '@prisma/client';
import { PaymentLinkState } from '../enums/payment-link-state.enum.js';
import { PaymentLinkWithPayments } from '../interfaces/payment-link-with-payments.interface.js';
import { isHeldMoney } from './unresolved-money.rules.js';

/** Money that has come says more than the dates: a link is paid once, and nobody pays while a person decides. */
export function paymentLinkState(
  { payments, revokedAt, expiresAt }: PaymentLinkWithPayments,
  now: Date,
): PaymentLinkState {
  if (payments.some(({ status }) => status === SubscriptionPaymentStatus.PAID))
    return PaymentLinkState.PAID;
  if (payments.some(({ transactions }) => transactions.some(isHeldMoney)))
    return PaymentLinkState.HELD;
  if (revokedAt) return PaymentLinkState.REVOKED;
  return expiresAt > now ? PaymentLinkState.ACTIVE : PaymentLinkState.EXPIRED;
}
