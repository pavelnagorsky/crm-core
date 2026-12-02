import { SmsMessageKind, SmsProviderKind } from '@prisma/client';

/** A rendered SMS ready for the queue. */
export interface NewSmsMessage {
  locationId: string;
  bookingId: string | null;
  phone: string;
  clientName: string | null;
  kind: SmsMessageKind;
  reminderKey: string | null;
  text: string;
  provider: SmsProviderKind;
  sender: string | null;
  sendAt: Date;
}
