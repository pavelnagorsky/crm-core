import { SmsMessageStatus } from '@prisma/client';
import { PlatformSmsOutcome } from '../enums/platform-sms-outcome.enum.js';

export const SMS_OUTCOME_STATUSES: Record<
  PlatformSmsOutcome,
  SmsMessageStatus[]
> = {
  [PlatformSmsOutcome.SENT]: [
    SmsMessageStatus.SENT,
    SmsMessageStatus.DELIVERED,
    SmsMessageStatus.UNKNOWN,
  ],
  [PlatformSmsOutcome.FAILED]: [
    SmsMessageStatus.NOT_DELIVERED,
    SmsMessageStatus.FAILED,
  ],
};
