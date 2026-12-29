import { PaymentLink, SubscriptionPayment } from '@prisma/client';

export interface PaymentLinkWithPayments extends PaymentLink {
  /** The latest first. */
  payments: SubscriptionPayment[];
}
