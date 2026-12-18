import { SmsMessageKind, StaffNotificationKind } from '@prisma/client';

/** An SMS to a client about a booking failed. */
export interface StaffNotificationSmsFailedData {
  kind: typeof StaffNotificationKind.SMS_FAILED;
  smsKind: SmsMessageKind;
  clientName: string | null;
  serviceTitle: string | null;
  staffName: string | null;
  resourceName: string | null;
  startAt: string;
  endAt: string;
}
