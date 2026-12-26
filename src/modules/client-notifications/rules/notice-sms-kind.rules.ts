import { BookingClientNoticeType, SmsMessageKind } from '@prisma/client';
import { BookingEventSmsKind } from '../interfaces/booking-event-sms-kind.type.js';

/** The event behind a notice: its switches and its texts. */
export function noticeSmsKind(
  type: BookingClientNoticeType,
  sessionCancelled: boolean,
): BookingEventSmsKind {
  switch (type) {
    case BookingClientNoticeType.CREATED:
      return SmsMessageKind.STAFF_CREATED;
    case BookingClientNoticeType.RESCHEDULED:
      return SmsMessageKind.STAFF_RESCHEDULED;
    case BookingClientNoticeType.CANCELLED:
      return sessionCancelled
        ? SmsMessageKind.SESSION_CANCELLED
        : SmsMessageKind.STAFF_CANCELLED;
    case BookingClientNoticeType.STAFF_CHANGED:
      return SmsMessageKind.SESSION_STAFF_CHANGED;
    case BookingClientNoticeType.WAITLIST_ENROLLED:
      return SmsMessageKind.WAITLIST_ENROLLED;
  }
}
