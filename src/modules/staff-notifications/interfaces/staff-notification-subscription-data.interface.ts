import { StaffNotificationKind, SubscriptionNoticeKind } from '@prisma/client';

/** A subscription reminder of the brand. */
export interface StaffNotificationSubscriptionData {
  kind: typeof StaffNotificationKind.SUBSCRIPTION_NOTICE;
  notice: SubscriptionNoticeKind;
  /** End of the trial or the paid period, or when access ends; ISO. */
  endsAt: string | null;
}
