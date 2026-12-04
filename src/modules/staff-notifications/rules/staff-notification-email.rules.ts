import { StaffNotificationEvent } from '@prisma/client';
import { StaffBookingEvent } from '../../notifications/enums/staff-booking-event.enum.js';

/** The booking email variant of a delivered notification; null for an event that is not about a booking. */
export function staffEmailVariant(
  event: StaffNotificationEvent,
  byClient: boolean,
): StaffBookingEvent | null {
  switch (event) {
    case StaffNotificationEvent.BOOKING_CREATED:
      return byClient
        ? StaffBookingEvent.CREATED_ONLINE
        : StaffBookingEvent.CREATED;
    case StaffNotificationEvent.BOOKING_REQUESTED:
      return StaffBookingEvent.REQUESTED;
    case StaffNotificationEvent.BOOKING_CHANGED:
      return byClient
        ? StaffBookingEvent.RESCHEDULED_BY_CLIENT
        : StaffBookingEvent.CHANGED;
    case StaffNotificationEvent.BOOKING_CANCELLED:
      return byClient
        ? StaffBookingEvent.CANCELLED_BY_CLIENT
        : StaffBookingEvent.CANCELLED;
    case StaffNotificationEvent.BOOKING_UNASSIGNED:
      return StaffBookingEvent.UNASSIGNED;
    case StaffNotificationEvent.BOOKING_CONFIRMED_BY_CLIENT:
      return StaffBookingEvent.CONFIRMED_BY_CLIENT;
    case StaffNotificationEvent.REVIEW_CREATED:
      return StaffBookingEvent.REVIEW;
    case StaffNotificationEvent.SMS_FAILED:
      return StaffBookingEvent.SMS_FAILED;
    case StaffNotificationEvent.SMS_SERVICE_FAILED:
    case StaffNotificationEvent.LOW_STOCK:
      return null;
  }
}
