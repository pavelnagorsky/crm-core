export interface StaffRequestsUnansweredNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  /** ONE or MANY: picks the subject and the text. */
  variant: 'ONE' | 'MANY';
  count: number;
  /** «4 дек». */
  dayLabel: string;
  /** «Анна К., Олег П.»: clients of the first requests; empty when none has a name. */
  clientNames: string;
  /** Requests not named in `clientNames`. */
  moreCount: number;
  /** The calendar of the location on that day. */
  calendarUrl: string;
}
