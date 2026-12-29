import { Prisma } from '@prisma/client';

/** Reads `PaymentWithMoney`. */
export const PAYMENT_MONEY_INCLUDE = {
  refunds: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
  transactions: { orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }] },
  periods: { select: { startsAt: true, endsAt: true } },
  addonPeriods: { select: { startsAt: true, endsAt: true } },
  documents: { select: { kind: true, createdAt: true } },
} satisfies Prisma.SubscriptionPaymentInclude;
