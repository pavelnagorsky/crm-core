import { SmsMessageKind } from '@prisma/client';

/** SMS about what the client did or what the salon confirmed, queued with the change. */
export type SmsSelfEventKind = Extract<
  SmsMessageKind,
  'SELF_BOOKED' | 'SELF_RESCHEDULED' | 'REQUEST_CONFIRMED'
>;
