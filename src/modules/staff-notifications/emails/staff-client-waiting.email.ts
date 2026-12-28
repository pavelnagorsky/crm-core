import { StaffClientWaitingNotification } from '../../notifications/messages/staff-client-waiting.notification.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';
import { crmUrl } from '../rules/staff-notification-email.rules.js';
import { staffNotificationPath } from '../rules/staff-notification-path.rules.js';

/** «Клиент ждёт ответа»: once, the reminder in 15 minutes has no email. */
export const staffClientWaitingEmail: StaffNotificationEmail = (context) => {
  const { data } = context;
  if (!('conversationId' in data) || data.isReminder) return null;
  return new StaffClientWaitingNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    clientName: data.clientName || 'Клиент',
    messageText: data.messageText,
    dialogUrl: crmUrl(
      staffNotificationPath(context.link, context.brandId),
      context.frontendDomain,
    ),
  });
};
