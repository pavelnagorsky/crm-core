import { SmsMessageKind } from '@prisma/client';

/** SMS about a staff change, queued by the bookings cron once the series of changes settles. */
export type SmsStaffNoticeKind = Extract<
  SmsMessageKind,
  | 'STAFF_CREATED'
  | 'STAFF_RESCHEDULED'
  | 'STAFF_CANCELLED'
  | 'SESSION_STAFF_CHANGED'
  | 'SESSION_CANCELLED'
>;
