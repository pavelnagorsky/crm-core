import { BillingPeriod, Prisma } from '@prisma/client';

/** An unfinished month of a pack that was paid with money. */
export interface PaidAiMonth {
  brandId: string;
  dialogs: number;
  payment: {
    billingPeriod: BillingPeriod | null;
    currency: string;
    amount: Prisma.Decimal;
  };
}
