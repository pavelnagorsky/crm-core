import { SmsMessageKind } from '@prisma/client';

export interface StaffNoticeSms {
  id: string;
  locationId: string;
  bookingId: string | null;
  kind: SmsMessageKind;
}
