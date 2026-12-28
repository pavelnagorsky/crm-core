import { SmsReminderRule } from './sms-reminder-rule.interface.js';

/** A reminder of a location with its switches. */
export interface ReminderChannelRule extends SmsReminderRule {
  /** By SMS. */
  enabled: boolean;
  /** By the bot of the salon. */
  telegram: boolean;
}
