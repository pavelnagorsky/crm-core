import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { SmsBalanceLow } from '../../sms-connection/events/sms-connection.events.js';
import { staffSmsBalanceEmail } from '../emails/staff-sms-balance.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/** The SMS balance lasts fewer than 7 days: those who manage the location's SMS connection. */
export const smsBalanceLow = defineStaffNotification({
  name: 'sms-balance-low',
  on: [SmsBalanceLow],
  kind: StaffNotificationKind.SMS_BALANCE_LOW,
  topic: StaffNotificationTopic.SMS_BALANCE,
  source: (event) => locationSource(event.locationId),
  audience: { byAccess: (access) => access.manageSettings },
  data: (_source, event) => ({
    kind: StaffNotificationKind.SMS_BALANCE_LOW,
    smsLeft: event.data.smsLeft,
    moneyLeft: event.data.moneyLeft,
    daysLeft: event.data.daysLeft,
  }),
  link: ({ locationId }) => ({
    type: StaffNotificationLinkType.SMS_CONNECTION,
    locationId,
  }),
  email: staffSmsBalanceEmail,
});
