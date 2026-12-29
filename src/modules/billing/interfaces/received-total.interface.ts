import { Prisma, SubscriptionPaymentPurpose } from '@prisma/client';

/** Money that came in a period less what went back in it, for one purpose in one currency. */
export interface ReceivedTotal {
  currency: string;
  purpose: SubscriptionPaymentPurpose;
  amount: Prisma.Decimal;
  /** Payments that came. */
  count: number;
}
