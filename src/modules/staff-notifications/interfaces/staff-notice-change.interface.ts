import { StaffNoticeBooking } from './staff-notice-booking.interface.js';
import { StaffNoticeSnapshot } from './staff-notice-snapshot.interface.js';

/** A colleague's change of a booking: the booking now and as the change found it. */
export interface StaffNoticeChange {
  booking: StaffNoticeBooking;
  /** Null: the change created the booking. */
  before: StaffNoticeSnapshot | null;
}
