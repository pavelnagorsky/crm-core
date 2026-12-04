import { StaffNotificationBookingKind } from './staff-notification-booking-kind.type.js';

/** What a person hears about colleagues' changes of a booking folded into one notification. */
export interface StaffNoticeOutcome {
  kind: StaffNotificationBookingKind;
  /** BOOKING_CHANGED that moved the start. */
  previousStartAt: Date | null;
}
