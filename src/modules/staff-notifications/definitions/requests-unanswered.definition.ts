import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { BookingRequestsUnanswered } from '../../bookings/events/booking.events.js';
import { STAFF_UNANSWERED_REQUESTS_NAMES } from '../constants/staff-notification-summary.constants.js';
import { staffRequestsUnansweredEmail } from '../emails/staff-requests-unanswered.email.js';
import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';
import { shortFullName } from '../../clients/rules/client-short-name.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { locationSource } from './staff-notification-sources.js';

/**
 * At 22:00 of the location, requests of the day nobody answered while their time has passed: a
 * master hears about their own, «Все записи филиала» about all. Nobody gets an empty row.
 */
export const requestsUnanswered = defineStaffNotification({
  name: 'requests-unanswered',
  on: [BookingRequestsUnanswered],
  when: (event) => event.data.requests.length > 0,
  kind: StaffNotificationKind.REQUESTS_UNANSWERED,
  topic: StaffNotificationTopic.REQUESTS_UNANSWERED,
  source: (event) => locationSource(event.locationId),
  audience: {
    own: (_source, event) => [
      ...new Set(
        event.data.requests.flatMap((request) => request.staffUserIds),
      ),
    ],
    toAll: true,
  },
  data: (_source, event, viewer) => {
    const requests = event.data.requests
      .filter(
        (request) =>
          viewer.whole || request.staffUserIds.includes(viewer.userId),
      )
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
    if (!requests.length) return null;
    return {
      kind: StaffNotificationKind.REQUESTS_UNANSWERED,
      day: event.data.day,
      count: requests.length,
      clientNames: requests
        .flatMap((request) => shortFullName(request.clientName) ?? [])
        .slice(0, STAFF_UNANSWERED_REQUESTS_NAMES),
    };
  },
  link: ({ locationId }, event) => ({
    type: StaffNotificationLinkType.CALENDAR_DAY,
    locationId,
    day: event.data.day,
  }),
  email: staffRequestsUnansweredEmail,
});
