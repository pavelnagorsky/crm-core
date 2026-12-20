import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

/**
 * The booking as the screen showed it: the write lock compares this version with the stored one,
 * so a change made after the screen was loaded ends in 409 BOOKING_CONCURRENT_UPDATE.
 */
export function atShownVersion(
  booking: BookingWithItems,
  shown: { expectedVersion: number },
): BookingWithItems {
  return { ...booking, version: shown.expectedVersion };
}
