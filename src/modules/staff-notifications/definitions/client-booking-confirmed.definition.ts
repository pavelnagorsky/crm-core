import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { BookingConfirmed } from '../../bookings/events/booking.events.js';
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

/** A client confirmed the visit by the link. */
export const clientBookingConfirmed = defineStaffNotification({
  name: 'client-booking-confirmed',
  on: [BookingConfirmed],
  when: byClientActor,
  kind: StaffNotificationKind.BOOKING_CONFIRMED_BY_CLIENT,
  topic: StaffNotificationTopic.CLIENT_CONFIRMED,
  byClient: true,
  source: (event, reader) => liveBookingSource(event.data.bookingId, reader),
  audience: { own: ({ booking }) => staffUserIds(booking.items), toAll: true },
  data: ({ booking }) =>
    bookingData(StaffNotificationKind.BOOKING_CONFIRMED_BY_CLIENT, booking),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: staffBookingEmail(StaffBookingEvent.CONFIRMED_BY_CLIENT),
});
