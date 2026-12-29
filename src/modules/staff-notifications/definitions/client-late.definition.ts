import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import { BookingClientLate } from '../../booking-lateness/events/booking-lateness.events.js';
import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';
import { staffBookingEmail } from '../emails/staff-booking.email.js';
import { isExpected } from '../rules/staff-booking-card.rules.js';
import {
  bookingData,
  bookingLink,
  staffUserIds,
} from '../rules/staff-notification-data.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { liveBookingSource } from './staff-notification-sources.js';

/** A client is late and has told it in the bot. Whoever hears of moved bookings hears of it. */
export const clientLate = defineStaffNotification({
  name: 'client-late',
  on: [BookingClientLate],
  kind: StaffNotificationKind.CLIENT_LATE,
  topic: StaffNotificationTopic.CHANGED,
  byClient: true,
  // Moved or closed since: nobody is late any more.
  source: async (event, reader) => {
    const source = await liveBookingSource(event.data.bookingId, reader);
    return source &&
      isExpected(source.booking) &&
      source.booking.startAt.toISOString() === event.data.startAt
      ? source
      : null;
  },
  audience: { own: ({ booking }) => staffUserIds(booking.items), toAll: true },
  data: ({ booking }, event) => ({
    ...bookingData(StaffNotificationKind.CLIENT_LATE, booking),
    lateMinutes: event.data.minutes,
  }),
  link: ({ booking }) => bookingLink(booking.locationId, booking.id),
  email: staffBookingEmail(StaffBookingEvent.CLIENT_LATE),
});
