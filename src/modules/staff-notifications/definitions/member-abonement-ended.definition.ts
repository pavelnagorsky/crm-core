import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { BookingCreated } from '../../bookings/events/booking.events.js';
import {
  bookingData,
  bookingLink,
} from '../rules/staff-notification-data.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { liveBookingSource } from './staff-notification-sources.js';

/**
 * The abonement of a permanent member of a group ran out: the system booked the next session at the
 * usual price. Told once, on the first such booking, to those who see all bookings. Bell only.
 */
export const memberAbonementEnded = defineStaffNotification({
  name: 'member-abonement-ended',
  on: [BookingCreated],
  when: (event) => event.data.abonementRanOut === true,
  kind: StaffNotificationKind.MEMBER_ABONEMENT_ENDED,
  topic: StaffNotificationTopic.NEW,
  source: (event, reader) => liveBookingSource(event.data.bookingId, reader),
  audience: { toAll: true },
  data: ({ booking }) =>
    bookingData(StaffNotificationKind.MEMBER_ABONEMENT_ENDED, booking),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: null,
});
