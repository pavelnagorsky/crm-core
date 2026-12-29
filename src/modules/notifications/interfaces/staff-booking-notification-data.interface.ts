import { PerformerRow } from './performer-row.interface.js';
import { StaffBookingEvent } from '../enums/staff-booking-event.enum.js';

export interface StaffBookingNotificationData {
  event: StaffBookingEvent;
  recipientEmail: string;
  recipientFirstName: string | null;
  bookingId: string;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** «Анна К.» */
  clientName: string | null;
  serviceTitle: string;
  /** «Сотрудник: Анна», «Стол: Пул 3». */
  performers: PerformerRow[];
  startAt: Date;
  endAt: Date;
  timezone: string;
  /** A move: the start before it. */
  previousStartAt: Date | null;
  /** A review: 1-5. */
  rating: number | null;
  /** SMS_FAILED: what the SMS was, e.g. «напоминание о записи». */
  smsLabel: string | null;
  /** CLIENT_LATE: for how long. */
  lateMinutes: number | null;
  bookingUrl: string;
}
