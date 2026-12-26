import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { ClientQuestionAsked } from '../../client-bot-conversations/events/client-conversation.events.js';
import { staffClientWaitingEmail } from '../emails/staff-client-waiting.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/**
 * A client of the bot waits for a person: everyone who leads the bookings of the location, the owner when all of them
 * have switched the topic off. More words in a talk somebody leads are for this person alone. In Telegram it is the card of the question, `client-bot-conversations` draws it.
 */
export const clientWaiting = defineStaffNotification({
  name: 'client-waiting',
  on: [ClientQuestionAsked],
  kind: StaffNotificationKind.CLIENT_WAITING,
  topic: StaffNotificationTopic.CLIENT_WAITING,
  source: (event) => locationSource(event.locationId),
  audience: {
    byAccess: (access) => access.manageBookings,
    ownersWhenNobody: true,
  },
  data: (_source, { data }, { userId }) =>
    data.leaderId && data.leaderId !== userId
      ? null
      : {
          kind: StaffNotificationKind.CLIENT_WAITING,
          conversationId: data.conversationId,
          clientName: data.clientName.trim(),
          messageText: data.text,
          isReminder: data.isReminder,
        },
  link: ({ locationId }, { data: { chatId } }) => ({
    type: StaffNotificationLinkType.CLIENT_DIALOG,
    locationId,
    chatId,
  }),
  email: staffClientWaitingEmail,
});
