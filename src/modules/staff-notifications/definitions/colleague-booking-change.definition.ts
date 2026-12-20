import { StaffNotificationKind, StaffNotificationTopic } from '@prisma/client';
import {
  BookingCancelled,
  BookingConfirmed,
  BookingCreated,
  BookingDeleted,
  BookingRescheduled,
  BookingRestored,
  BookingStatusChanged,
  BookingUpdated,
} from '../../bookings/events/booking.events.js';
import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';
import { staffBookingEmail } from '../emails/staff-booking.email.js';
import { changeSnapshot } from '../rules/staff-notice-coalesce.rules.js';
import { defineStaffNotification } from './define-staff-notification.js';
import { byClientActor } from './staff-notification-sources.js';

/**
 * A colleague created, moved, changed, cancelled, restored or deleted a booking. Each master before
 * and after gets one row that later changes fold into, delivered 2 minutes after the last of them;
 * the author is never told. Changes that touch neither the time, the services, the masters nor
 * whether the booking is live (price, comment, confirming a request) tell nobody. Neither does what
 * came with a group session or a series: the master would hear of every participant.
 */
export const colleagueBookingChange = defineStaffNotification({
  name: 'colleague-booking-change',
  on: [
    BookingCreated,
    BookingRescheduled,
    BookingUpdated,
    BookingConfirmed,
    BookingCancelled,
    BookingRestored,
    BookingDeleted,
    BookingStatusChanged,
  ],
  when: (event) =>
    !byClientActor(event) &&
    !('origin' in event.data && event.data.origin !== undefined),
  coalesce: true,
  bookingId: (event) => event.data.bookingId,
  before: (event, booking) => changeSnapshot(event.data, booking),
  outcomes: [
    {
      kind: StaffNotificationKind.BOOKING_CREATED,
      topic: StaffNotificationTopic.NEW,
      email: staffBookingEmail(StaffBookingEvent.CREATED),
    },
    {
      kind: StaffNotificationKind.BOOKING_CHANGED,
      topic: StaffNotificationTopic.CHANGED,
      email: staffBookingEmail(StaffBookingEvent.CHANGED),
    },
    {
      kind: StaffNotificationKind.BOOKING_CANCELLED,
      topic: StaffNotificationTopic.CANCELLED,
      email: staffBookingEmail(StaffBookingEvent.CANCELLED),
    },
    {
      kind: StaffNotificationKind.BOOKING_UNASSIGNED,
      topic: StaffNotificationTopic.CANCELLED,
      email: staffBookingEmail(StaffBookingEvent.UNASSIGNED),
    },
  ],
});
