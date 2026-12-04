import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { BookingRescheduled } from '../../bookings/events/booking.events.js';
import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';
import { staffBookingEmail } from '../emails/staff-booking.email.js';
import {
  bookingData,
  bookingLink,
  staffUserIds,
} from '../rules/staff-notification-data.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';
import {
  byClientActor,
  liveBookingSource,
} from './staff-notification-sources.js';

/** A client moved their booking by the link. */
export const clientBookingRescheduled = defineStaffNotification({
  name: 'client-booking-rescheduled',
  on: [BookingRescheduled],
  when: byClientActor,
  kind: StaffNotificationKind.BOOKING_CHANGED,
  topic: StaffNotificationTopic.CHANGED,
  byClient: true,
  source: (event, reader) => liveBookingSource(event.data.bookingId, reader),
  audience: { own: ({ booking }) => staffUserIds(booking.items), toAll: true },
  data: ({ booking }, event) =>
    bookingData(
      StaffNotificationKind.BOOKING_CHANGED,
      booking,
      event.data.before.startAt,
    ),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: staffBookingEmail(StaffBookingEvent.RESCHEDULED_BY_CLIENT),
});
