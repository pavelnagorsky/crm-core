import { BookingBefore } from '../interfaces/booking-before.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

/** The booking as an action found it, for its domain event. */
export function toBookingBefore(booking: BookingWithItems): BookingBefore {
  return {
    clientId: booking.clientId,
    status: booking.status,
    startAt: booking.startAt.toISOString(),
    endAt: booking.endAt.toISOString(),
    staffIds: [...new Set(booking.items.map((item) => item.staffId))],
    serviceIds: booking.items.map((item) => item.serviceId),
    groupSessionId: booking.groupSessionId,
    partySize: booking.partySize,
  };
}
