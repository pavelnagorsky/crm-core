import { StaffNotificationBookingKind } from './staff-notification-booking-kind.type.js';

/** A booking notification as of the event; dates ISO. */
export interface StaffNotificationBookingData {
  kind: StaffNotificationBookingKind;
  /** «Анна К.» */
  clientName: string | null;
  serviceTitle: string | null;
  /** People of the booking, comma-separated. */
  staffName: string | null;
  /** Resources of the booking (tables, rooms), comma-separated. */
  resourceName: string | null;
  startAt: string;
  endAt: string;
  /** A move: the start before it. */
  previousStartAt: string | null;
  /** A client move the salon confirms again; absent on other notifications. */
  awaitsConfirmation?: boolean;
  /** Made in the Telegram bot of the business; absent on other bookings. */
  viaBot?: boolean;
  /** CLIENT_LATE: for how long. */
  lateMinutes?: number;
}
