import { SmsMessageStatus } from '@prisma/client';

/** What a service tells about a sent message; a message it does not know about is left out. */
export type SmsDeliveryStatus = Extract<
  SmsMessageStatus,
  'SENT' | 'DELIVERED' | 'NOT_DELIVERED'
>;
