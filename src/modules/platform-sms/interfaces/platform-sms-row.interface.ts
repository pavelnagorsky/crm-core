import { SmsMessageKind, SmsMessageStatus } from '@prisma/client';

export interface PlatformSmsRow {
  id: string;
  brandId: string;
  phone: string;
  /** Null for a phone code of Klendo. */
  kind: SmsMessageKind | null;
  status: SmsMessageStatus;
  errorCode: string | null;
  createdAt: Date;
  sentAt: Date | null;
}
