import { SmsMessageKind } from '@prisma/client';

/** SMS about a staff change or a seat from the waitlist, queued when the client notice is due. */
export type SmsStaffNoticeKind = Extract<
  SmsMessageKind,
  | 'STAFF_CREATED'
  | 'STAFF_RESCHEDULED'
  | 'STAFF_CANCELLED'
  | 'SESSION_STAFF_CHANGED'
  | 'SESSION_CANCELLED'
  | 'WAITLIST_ENROLLED'
>;
