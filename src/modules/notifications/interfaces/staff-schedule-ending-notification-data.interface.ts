import { StaffScheduleEndingEmailLine } from './staff-schedule-ending-email-line.interface.js';

export interface StaffScheduleEndingNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** OWN: the reader's own schedule; ONE or MANY masters otherwise. */
  variant: 'OWN' | 'ONE' | 'MANY';
  /** «Ольга, Дмитрий»: up to 3 names, for the subject. */
  names: string;
  /** Masters not named in `names`. */
  moreCount: number;
  /** «12 дек»: the earliest last shift, for the subject. */
  dayLabel: string;
  /** Every master of the row with the day of their last shift («12 дек»). */
  staff: StaffScheduleEndingEmailLine[];
  /** The «График» tab of the master, or the staff list. */
  scheduleUrl: string;
}
