import { SmsReminderKind } from '@prisma/client';

/** When a reminder is due, relative to the visit start. */
export interface SmsReminderRule {
  kind: SmsReminderKind;
  /** DAYS_AT_TIME: days before the visit day. */
  days: number | null;
  /** DAYS_AT_TIME: "HH:MM", location time. */
  time: string | null;
  /** HOURS_BEFORE: hours before the start. */
  hours: number | null;
}
