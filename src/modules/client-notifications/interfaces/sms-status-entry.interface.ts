import { SmsMessageStatus } from '@prisma/client';

/** The delivery state of one SMS. */
export interface SmsStatusEntry {
  status: SmsMessageStatus;
  errorCode: string | null;
}
