import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { BookingCancelled } from '../../bookings/events/booking.events.js';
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

/** A client cancelled their booking by the link. */
export const clientBookingCancelled = defineStaffNotification({
  name: 'client-booking-cancelled',
  on: [BookingCancelled],
  when: byClientActor,
  kind: StaffNotificationKind.BOOKING_CANCELLED,
  topic: StaffNotificationTopic.CANCELLED,
  byClient: true,
  source: (event, reader) => liveBookingSource(event.data.bookingId, reader),
  audience: { own: ({ booking }) => staffUserIds(booking.items), toAll: true },
  data: ({ booking }) =>
    bookingData(StaffNotificationKind.BOOKING_CANCELLED, booking),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: staffBookingEmail(StaffBookingEvent.CANCELLED_BY_CLIENT),
});
