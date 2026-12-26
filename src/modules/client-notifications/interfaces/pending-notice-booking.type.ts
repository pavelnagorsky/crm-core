import { BookingNoticeBooking } from './booking-notice-booking.interface.js';

/** A booking as the notice waiting for its client needs it. */
export type PendingNoticeBooking = Omit<
  BookingNoticeBooking,
  'id' | 'updatedAt'
> & { id: string };
