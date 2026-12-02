import { SmsMessage } from '@prisma/client';

export interface SmsSearchResult {
  items: (SmsMessage & { booking: { startAt: Date } | null })[];
  totalItems: number;
}
