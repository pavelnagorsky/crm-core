import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { SmsServiceFailed } from '../../sms-connection/events/sms-connection.events.js';
import { staffSmsServiceEmail } from '../emails/staff-sms-service.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/**
 * The location's SMS service refuses every message: those who can fix the connection hear about it
 * at once, whatever their scope. `sms-connection` makes sure it is once per breakdown.
 */
export const smsServiceFailed = defineStaffNotification({
  name: 'sms-service-failed',
  on: [SmsServiceFailed],
  kind: StaffNotificationKind.SMS_SERVICE_FAILED,
  topic: StaffNotificationTopic.SMS_SERVICE,
  source: (event) => locationSource(event.locationId),
  audience: { byAccess: (access) => access.manageSettings },
  data: (_source, event) => ({
    kind: StaffNotificationKind.SMS_SERVICE_FAILED,
    smsProvider: event.data.provider,
    smsError: event.data.error,
  }),
  link: ({ locationId }) => ({
    type: StaffNotificationLinkType.SMS_CONNECTION,
    locationId,
  }),
  email: staffSmsServiceEmail,
});
