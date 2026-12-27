import { PhoneCodeSmsStatus } from '@prisma/client';

export interface PhoneCodeSnapshot {
  sent: number;
  failed: number;
  /** Statuses of the newest answered ones of the period, newest first. */
  latest: PhoneCodeSmsStatus[];
  /** Of any time. */
  lastSentAt: Date | null;
}
