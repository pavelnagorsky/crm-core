import { SmsBooking } from '../../client-notifications/interfaces/sms-booking.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

/** What a client SMS about the booking needs, from the booking as it is now. */
export function toSmsBooking(booking: BookingWithItems): SmsBooking {
  return {
    id: booking.id,
    locationId: booking.locationId,
    status: booking.status,
    startAt: booking.startAt,
    createdAt: booking.createdAt,
    clientPhone: booking.clientPhone,
    clientFirstName: booking.clientFirstName,
    clientLastName: booking.clientLastName,
    staffNames: [
      ...new Set(
        [...booking.items]
          .sort((left, right) => left.sortOrder - right.sortOrder)
          .map((item) => item.staffName.trim())
          .filter(Boolean),
      ),
    ],
  };
}
