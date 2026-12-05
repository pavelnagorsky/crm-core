import { BookingNoticeState } from './booking-notice-state.interface.js';
import { ClientNotificationsRow } from './client-notifications-row.interface.js';
import { NoticeBooking } from './notice-booking.interface.js';

/** What a booking change needs to work out the next pending notice. */
export interface BookingNoticeChange {
  pending: BookingNoticeState | null;
  /** The booking as it is now. */
  booking: NoticeBooking;
  settings: ClientNotificationsRow;
  /** When the change happened. */
  at: Date;
  /** When a notice of this change goes out. */
  sendAt: Date;
}
