import { BookingNoticeSubject } from './booking-notice-subject.interface.js';

/** A booking just written by staff, as the notice preview needs it. */
export interface BookingNoticeBooking extends BookingNoticeSubject {
  locationId: string;
  /** When it was written: the undo window counts from it. */
  updatedAt: Date;
}
