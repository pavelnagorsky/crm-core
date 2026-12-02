/** A reminder of a booking that is due: when it goes out and the key that keeps it single. */
export interface SmsReminderDue {
  sendAt: Date;
  reminderKey: string;
}
