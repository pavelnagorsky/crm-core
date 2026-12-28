import { SmsReminderDue } from './sms-reminder-due.interface.js';

/** A reminder of a booking with the channels it is switched on for. */
export interface BookingReminderMoment extends SmsReminderDue {
  sms: boolean;
  telegram: boolean;
}
