import { Prisma } from '@prisma/client';

/** What a payment request is for, as the columns of its row. */
export type RequestedPurchase = Required<
  Pick<Prisma.SubscriptionPaymentUncheckedCreateInput, 'purpose'>
> &
  Pick<
    Prisma.SubscriptionPaymentUncheckedCreateInput,
    | 'planId'
    | 'planName'
    | 'billingPeriod'
    | 'ownerComment'
    | 'addonKind'
    | 'addonDialogs'
    | 'addonPeriodIds'
    | 'title'
    | 'linkId'
  >;
