import { SubscriptionNoticeKind } from '@prisma/client';

/** The reminders about auto-renewal, of the plan and of the AI for clients. */
export type RenewalNoticeKind = Extract<
  SubscriptionNoticeKind,
  | 'RENEWAL_UPCOMING'
  | 'RENEWAL_INVOICED'
  | 'RENEWAL_FAILED'
  | 'RENEWAL_PRICE_CHANGED'
  | 'AI_RENEWAL_UPCOMING'
  | 'AI_RENEWAL_INVOICED'
  | 'AI_RENEWAL_FAILED'
  | 'AI_RENEWAL_PRICE_CHANGED'
>;
