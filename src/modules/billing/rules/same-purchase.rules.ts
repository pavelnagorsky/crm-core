import { Prisma, SubscriptionPayment } from '@prisma/client';

type Purchase = Prisma.SubscriptionPaymentUncheckedCreateInput;

const COLUMNS = [
  'purpose',
  'planId',
  'billingPeriod',
  'addonKind',
  'addonDialogs',
  'currency',
  'source',
  'providerCode',
  'providerAccount',
  'createdById',
  'linkId',
] satisfies (keyof SubscriptionPayment & keyof Purchase)[];

/** The same person asks to pay the same money for the same thing in the same way. */
export function isSamePurchase(
  open: SubscriptionPayment,
  wanted: Omit<Purchase, 'subscriptionId' | 'brandId'>,
): boolean {
  const months = (wanted.addonPeriodIds ?? []) as string[];
  return (
    COLUMNS.every((key) => open[key] === (wanted[key] ?? null)) &&
    open.amount.eq(wanted.amount as Prisma.Decimal) &&
    open.addonPeriodIds.join() === months.join()
  );
}
