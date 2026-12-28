import {
  BookingStatus,
  StaffNotificationKind,
  StaffNotificationTopic,
} from '@prisma/client';
import { BookingCreated } from '../../bookings/events/booking.events.js';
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

/** A client booked online, already confirmed. */
export const clientBookingCreated = defineStaffNotification({
  name: 'client-booking-created',
  on: [BookingCreated],
  when: (event) =>
    byClientActor(event) && event.data.status !== BookingStatus.PENDING,
  kind: StaffNotificationKind.BOOKING_CREATED,
  topic: StaffNotificationTopic.NEW,
  byClient: true,
  source: (event, reader) => liveBookingSource(event.data.bookingId, reader),
  audience: { own: ({ booking }) => staffUserIds(booking.items), toAll: true },
  data: ({ booking }) =>
    bookingData(StaffNotificationKind.BOOKING_CREATED, booking),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: (context) =>
    staffBookingEmail(
      'viaBot' in context.data && context.data.viaBot
        ? StaffBookingEvent.CREATED_IN_BOT
        : StaffBookingEvent.CREATED_ONLINE,
    )(context),
});
