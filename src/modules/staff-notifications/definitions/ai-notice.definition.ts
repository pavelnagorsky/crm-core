import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { AiNoticeDue } from '../../ai-allowance/events/ai-allowance.events.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { placeSource } from './staff-notification-sources.js';

/**
 * The requests to the AI or the dialogues of the AI for clients run out: the brand owners, a row of the whole brand. Its email goes with the billing ones,
 * whatever the settings of the person.
 */
export const aiNotice = defineStaffNotification({
  name: 'ai-notice',
  on: [AiNoticeDue],
  scope: 'brand',
  kind: StaffNotificationKind.AI_NOTICE,
  topic: StaffNotificationTopic.SUBSCRIPTION,
  source: () => placeSource(null),
  audience: { byAccess: (access) => access.owner },
  data: (_source, { data: { feature, kind, requests } }) => ({
    kind: StaffNotificationKind.AI_NOTICE,
    feature,
    notice: kind,
    requests,
  }),
  link: () => ({ type: StaffNotificationLinkType.BILLING }),
  email: null,
});
