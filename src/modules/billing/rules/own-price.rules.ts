import { BillingPeriod, Prisma, Subscription } from '@prisma/client';

/** The price agreed with this business alone for the period, its own one by default. */
export function ownPriceOf(
  subscription: Pick<
    Subscription,
    'billingPeriod' | 'customMonthlyPrice' | 'customYearlyPrice'
  >,
  period: BillingPeriod | null = subscription.billingPeriod,
): Prisma.Decimal | null {
  return period === BillingPeriod.YEAR
    ? subscription.customYearlyPrice
    : subscription.customMonthlyPrice;
}
