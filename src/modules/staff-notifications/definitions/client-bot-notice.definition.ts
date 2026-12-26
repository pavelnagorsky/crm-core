import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { ClientBotTroubled } from '../../client-bot/events/client-bot.events.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { placeSource } from './staff-notification-sources.js';

/** The bot of the business does not work or belongs to its previous owner: only an owner can mend it. */
export const clientBotNotice = defineStaffNotification({
  name: 'client-bot-notice',
  on: [ClientBotTroubled],
  scope: 'brand',
  kind: StaffNotificationKind.CLIENT_BOT_NOTICE,
  topic: StaffNotificationTopic.SUBSCRIPTION,
  source: () => placeSource(null),
  audience: { byAccess: (access) => access.owner },
  data: (_source, { data: { trouble } }) => ({
    kind: StaffNotificationKind.CLIENT_BOT_NOTICE,
    trouble,
  }),
  link: () => ({ type: StaffNotificationLinkType.CLIENT_BOT }),
  email: null,
});
