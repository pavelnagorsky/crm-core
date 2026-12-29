import {
  AiAddonPeriod,
  PaymentDocument,
  PaymentRefund,
  ProviderTransaction,
  SubscriptionPayment,
  SubscriptionPeriod,
} from '@prisma/client';

/** A payment with everything that has moved for it and what it has bought. */
export interface PaymentWithMoney extends SubscriptionPayment {
  /** The oldest first. */
  refunds: PaymentRefund[];
  transactions: ProviderTransaction[];
  /** What it has bought and has not returned; empty when it was a service of ours. */
  periods: Pick<SubscriptionPeriod, 'startsAt' | 'endsAt'>[];
  addonPeriods: Pick<AiAddonPeriod, 'startsAt' | 'endsAt'>[];
  /** Already made. */
  documents: Pick<PaymentDocument, 'kind' | 'createdAt'>[];
}
