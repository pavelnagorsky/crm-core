import { StaffNotificationKind } from '@prisma/client';
import { StaffTimeClosedNotification } from '../../notifications/messages/staff-time-closed.notification.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';
import { crmUrl } from '../rules/staff-notification-email.rules.js';
import { staffNotificationPath } from '../rules/staff-notification-path.rules.js';
import { closedTimeWhen } from '../texts/time-closed.text.js';

/** «Время закрыто» and «Время открыто»; the button opens the calendar on that day. */
export const staffTimeClosedEmail: StaffNotificationEmail = (context) => {
  const { data } = context;
  if (data.kind !== StaffNotificationKind.TIME_CLOSED) return null;
  return new StaffTimeClosedNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    variant: data.closed ? 'CLOSED' : 'OPENED',
    staffName: data.staffName,
    whenLabel: closedTimeWhen(data, {
      timezone: context.timezone,
      now: new Date(),
    }),
    repeating: data.repeating,
    bookingCount: data.bookingCount,
    calendarUrl: crmUrl(
      staffNotificationPath(context.link, context.brandId),
      context.frontendDomain,
    ),
  });
};
