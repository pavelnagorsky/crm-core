import {
  PaymentLink,
  ProviderTransaction,
  SubscriptionPayment,
} from '@prisma/client';

export interface PaymentLinkWithPayments extends PaymentLink {
  /** The latest first. */
  payments: (SubscriptionPayment & { transactions: ProviderTransaction[] })[];
}
