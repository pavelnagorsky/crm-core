import { BookingStatus } from '../enums/booking-status.enum.js';

/**
 * Visits that hold their staff member's time: every status but CANCELLED. A deleted visit
 * holds nothing. Availability, conflicts and the re-check under the slot lock read these.
 */
export const OCCUPYING_BOOKING_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
  BookingStatus.NO_SHOW,
];

/** Visits that count as used capacity in analytics. No-show visits do not count. */
export const LOAD_BOOKING_STATUSES: readonly BookingStatus[] = [
  BookingStatus.PENDING,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
];
