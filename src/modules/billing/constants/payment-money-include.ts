import { Prisma } from '@prisma/client';

/** Reads `PaymentWithMoney`. */
export const PAYMENT_MONEY_INCLUDE = {
  refunds: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  transactions: { orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] },
} satisfies Prisma.SubscriptionPaymentInclude;
