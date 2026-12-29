import {
  PaymentRefund,
  ProviderTransaction,
  SubscriptionPayment,
} from '@prisma/client';

/** A payment with everything that has moved for it. */
export interface PaymentWithMoney extends SubscriptionPayment {
  /** The oldest first. */
  refunds: PaymentRefund[];
  transactions: ProviderTransaction[];
}
