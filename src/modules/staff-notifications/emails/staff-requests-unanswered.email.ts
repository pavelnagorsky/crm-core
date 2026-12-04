import { StaffNotificationKind } from '@prisma/client';
import { StaffRequestsUnansweredNotification } from '../../notifications/messages/staff-requests-unanswered.notification.js';
import {
  crmUrl,
  shortDayLabel,
} from '../rules/staff-notification-email.rules.js';
import { StaffNotificationEmail } from '../interfaces/staff-notification-email.type.js';

/** «Заявки без ответа»: the day, the first clients and the way to the calendar of that day. */
export const staffRequestsUnansweredEmail: StaffNotificationEmail = (
  context,
) => {
  const { data } = context;
  if (data.kind !== StaffNotificationKind.REQUESTS_UNANSWERED) return null;
  return new StaffRequestsUnansweredNotification({
    recipientEmail: context.recipientEmail,
    recipientFirstName: context.recipientFirstName,
    locationId: context.locationId,
    locationName: context.locationName,
    variant: data.count > 1 ? 'MANY' : 'ONE',
    count: data.count,
    dayLabel: shortDayLabel(data.day),
    clientNames: data.clientNames.join(', '),
    moreCount: data.clientNames.length
      ? data.count - data.clientNames.length
      : 0,
    calendarUrl: crmUrl(
      `/app/locations/${context.locationId}/calendar?date=${data.day}`,
      context.frontendDomain,
    ),
  });
};
