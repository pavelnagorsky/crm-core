import { Prisma, SubscriptionPaymentPurpose } from '@prisma/client';

/** Money that came in a period, for one purpose in one currency. */
export interface ReceivedTotal {
  currency: string;
  purpose: SubscriptionPaymentPurpose;
  amount: Prisma.Decimal;
  count: number;
}
