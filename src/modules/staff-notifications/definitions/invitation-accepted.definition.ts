import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { InvitationAccepted } from '../../access/events/access.events.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { placeSource } from './staff-notification-sources.js';

/**
 * A person accepted an invitation: who sent it and the brand owners, never the person. A row of
 * the location of the access, or of the whole brand for brand access.
 */
export const invitationAccepted = defineStaffNotification({
  name: 'invitation-accepted',
  on: [InvitationAccepted],
  scope: 'brand',
  kind: StaffNotificationKind.INVITATION_ACCEPTED,
  topic: StaffNotificationTopic.TEAM,
  source: (event) => placeSource(event.locationId),
  audience: {
    byAccess: (access) => access.owner,
    named: {
      userIds: (_source, event) =>
        event.data.invitedByUserId &&
        event.data.invitedByUserId !== event.data.userId
          ? [event.data.invitedByUserId]
          : [],
      offer: (access) => access.manageTeam,
    },
  },
  data: (_source, event) => ({
    kind: StaffNotificationKind.INVITATION_ACCEPTED,
    name: event.data.name,
    roleTitle: event.data.roleTitle,
  }),
  link: ({ locationId }, event) => ({
    type: StaffNotificationLinkType.TEAM_MEMBER,
    locationId,
    userId: event.data.userId,
  }),
  email: null,
});
