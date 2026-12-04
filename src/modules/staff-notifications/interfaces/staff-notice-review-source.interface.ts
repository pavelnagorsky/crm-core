import { StaffNoticeBooking } from './staff-notice-booking.interface.js';
import { StaffNoticeReview } from './staff-notice-review.interface.js';
import { StaffNotificationSource } from './staff-notification-source.interface.js';

/** A new review with its booking, if any, and the masters it is about. */
export interface StaffNoticeReviewSource extends StaffNotificationSource {
  review: StaffNoticeReview;
  booking: StaffNoticeBooking | null;
  ownUserIds: string[];
}
