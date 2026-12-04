import {
  SmsMessageKind,
  StaffNotificationKind,
  StaffNotificationTopic,
} from '@prisma/client';
import { SmsMessageFailed } from '../../client-notifications/events/client-notifications.events.js';
import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';
import { staffBookingEmail } from '../emails/staff-booking.email.js';
import {
  bookingLink,
  visitFields,
} from '../rules/staff-notification-data.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { liveBookingSource } from './staff-notification-sources.js';

/** An SMS to a client about a booking finally failed: everyone following the location. */
export const smsFailed = defineStaffNotification({
  name: 'sms-failed',
  on: [SmsMessageFailed],
  when: (event) =>
    event.data.kind !== SmsMessageKind.TEST && !!event.data.bookingId,
  kind: StaffNotificationKind.SMS_FAILED,
  topic: StaffNotificationTopic.SMS_FAILED,
  source: (event, reader) => liveBookingSource(event.data.bookingId!, reader),
  audience: { toAll: true },
  data: ({ booking }, event) => ({
    kind: StaffNotificationKind.SMS_FAILED,
    smsKind: event.data.kind,
    ...visitFields(booking),
  }),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: staffBookingEmail(StaffBookingEvent.SMS_FAILED),
});
