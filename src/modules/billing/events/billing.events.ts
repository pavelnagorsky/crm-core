import { SubscriptionNoticeKind } from '@prisma/client';
import { defineDomainEvent } from '../../domain-events/define-domain-event.js';

/**
 * A subscription reminder became due (the same moments as the billing emails): the trial or the
 * paid period is ending, access got limited or ended. Brand-wide (`brandId`, no location),
 * actor SYSTEM. Published in the transaction that records the notice.
 */
export const SubscriptionNoticeDue = defineDomainEvent<{
  subscriptionId: string;
  kind: SubscriptionNoticeKind;
  /** End of the trial or the paid period, or when access ends; ISO. */
  endsAt: string | null;
}>('billing.subscription-notice-due');
