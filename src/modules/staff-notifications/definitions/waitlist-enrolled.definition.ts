import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { BookingEventOrigin } from '../../bookings/enums/booking-event-origin.enum.js';
import { BookingCreated } from '../../bookings/events/booking.events.js';
import {
  bookingData,
  bookingLink,
  staffUserIds,
} from '../rules/staff-notification-data.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { liveBookingSource } from './staff-notification-sources.js';

/**
 * A seat freed up and the system booked the first guest of the waitlist (docs/
 * companies-groups-tech.md, 8.4). To the trainer and those who see all bookings. Bell only.
 */
export const waitlistEnrolled = defineStaffNotification({
  name: 'waitlist-enrolled',
  on: [BookingCreated],
  when: (event) => event.data.origin === BookingEventOrigin.WAITLIST,
  kind: StaffNotificationKind.WAITLIST_ENROLLED,
  topic: StaffNotificationTopic.NEW,
  source: (event, reader) => liveBookingSource(event.data.bookingId, reader),
  audience: { own: ({ booking }) => staffUserIds(booking.items), toAll: true },
  data: ({ booking }) =>
    bookingData(StaffNotificationKind.WAITLIST_ENROLLED, booking),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: null,
});
