import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { SubscriptionNoticeDue } from '../../billing/events/billing.events.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { placeSource } from './staff-notification-sources.js';

/**
 * A subscription reminder became due: the brand owners, a row of the whole brand. Bell only: the
 * billing emails already go.
 */
export const subscriptionNotice = defineStaffNotification({
  name: 'subscription-notice',
  on: [SubscriptionNoticeDue],
  scope: 'brand',
  kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
  topic: StaffNotificationTopic.SUBSCRIPTION,
  source: () => placeSource(null),
  audience: { byAccess: (access) => access.owner },
  data: (_source, event) => ({
    kind: StaffNotificationKind.SUBSCRIPTION_NOTICE,
    notice: event.data.kind,
    endsAt: event.data.endsAt,
  }),
  link: () => ({ type: StaffNotificationLinkType.BILLING }),
  email: null,
});
