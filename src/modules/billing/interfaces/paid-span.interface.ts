import { SubscriptionPeriod } from '@prisma/client';

/** Days of the plan that one payment has paid for. */
export type PaidSpan = Pick<
  SubscriptionPeriod,
  'paymentId' | 'monthlyPrice' | 'startsAt' | 'endsAt'
>;
