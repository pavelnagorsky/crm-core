import { SmsMessageStatus } from '@prisma/client';

/** Messages the service took and most likely charged for; FAILED and QUEUED never went out. */
export const SMS_TAKEN_STATUSES: readonly SmsMessageStatus[] = [
  SmsMessageStatus.SENT,
  SmsMessageStatus.DELIVERED,
  SmsMessageStatus.NOT_DELIVERED,
  SmsMessageStatus.UNKNOWN,
];
