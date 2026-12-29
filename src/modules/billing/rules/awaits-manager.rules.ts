import {
  PaymentSource,
  Prisma,
  SubscriptionPayment,
  SubscriptionPaymentStatus,
} from '@prisma/client';

/**
 * Payments a manager has to act on: the business asked for the bank details. An open online payment is not one of them:
 * the business pays by itself or changes its mind.
 */
export const AWAITS_MANAGER_WHERE = {
  status: SubscriptionPaymentStatus.PENDING,
  source: PaymentSource.MANUAL,
} satisfies Prisma.SubscriptionPaymentWhereInput;

export function awaitsManager(
  payment: Pick<SubscriptionPayment, 'status' | 'source'> | null,
): boolean {
  return (
    payment?.status === AWAITS_MANAGER_WHERE.status &&
    payment.source === AWAITS_MANAGER_WHERE.source
  );
}
