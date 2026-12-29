import { SubscriptionPaymentMethod } from '@prisma/client';

/** How and when the money of a payment came. */
export interface PaidMoney {
  paidAt: Date;
  method: SubscriptionPaymentMethod;
  reference?: string | null;
  adminNote?: string | null;
}
