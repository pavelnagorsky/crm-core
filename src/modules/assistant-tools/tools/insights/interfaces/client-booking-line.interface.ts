import { BookingStatus } from '../../../../bookings/enums/booking-status.enum.js';

/** A booking of the client card history, worded for the answer. */
export interface ClientBookingLine {
  status: BookingStatus;
  /** Day of the start in the booking's own time zone, YYYY-MM-DD. */
  day: string;
  text: string;
}
