import { StaffSmsServiceNotification } from '../../notifications/messages/staff-sms-service.notification.js';
import { STAFF_SMS_PROVIDER_NAMES } from '../constants/staff-sms-provider-names.constants.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';

/** «SMS-сервис не работает»: the service, the reason and the way to the connection. */
export const staffSmsServiceEmail: StaffNotificationEmail = (context) => {
  const { data } = context;
  if (!('smsProvider' in data)) return null;
  return new StaffSmsServiceNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    providerName: STAFF_SMS_PROVIDER_NAMES[data.smsProvider],
    error: data.smsError,
    settingsUrl: new URL(
      `/app/locations/${context.locationId}/notifications`,
      context.frontendDomain,
    ).toString(),
  });
};
