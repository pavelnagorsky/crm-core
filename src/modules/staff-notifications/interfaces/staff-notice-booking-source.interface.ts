import { StaffNoticeBooking } from './staff-notice-booking.interface.js';
import { StaffNotificationSource } from './staff-notification-source.interface.js';

/** A notification about a booking that still exists. */
export interface StaffNoticeBookingSource extends StaffNotificationSource {
  bookingId: string;
  booking: StaffNoticeBooking;
}
