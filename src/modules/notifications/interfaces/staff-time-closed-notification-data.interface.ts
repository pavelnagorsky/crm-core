export interface StaffTimeClosedNotificationData {
  recipientEmail: string;
  recipientFirstName: string | null;
  locationId: string;
  /** Named when the recipient works in more than one location. */
  locationName: string | null;
  variant: 'CLOSED' | 'OPENED';
  staffName: string;
  /** «5 декабря, 14:00-18:00». */
  whenLabel: string;
  repeating: boolean;
  /** Visits inside the closed time; 0 when there are none. */
  bookingCount: number;
  calendarUrl: string;
}
