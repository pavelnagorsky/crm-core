import { SubscriptionPaymentPurpose } from '@prisma/client';

/** What is bought again and again, as an enum of a route. The plan is first: the AI does not work without it. */
export const RENEWAL_PURPOSES = {
  [SubscriptionPaymentPurpose.PLAN]: SubscriptionPaymentPurpose.PLAN,
  [SubscriptionPaymentPurpose.AI_CLIENT_BOOKING]:
    SubscriptionPaymentPurpose.AI_CLIENT_BOOKING,
} as const;
