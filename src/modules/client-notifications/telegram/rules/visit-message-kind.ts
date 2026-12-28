import { BookingStatus, SmsMessageKind } from '@prisma/client';
import { BookingEventSmsKind } from '../../interfaces/booking-event-sms-kind.type.js';
import { BookingMessageKind } from '../enums/booking-message-kind.enum.js';
import { VisitMessageKind } from '../interfaces/visit-message-kind.type.js';

/** The message of the bot about an event; `known`: the status the client knew before it. */
export function visitMessageKind(
  event: BookingEventSmsKind,
  status: BookingStatus,
  known: BookingStatus | null,
): VisitMessageKind {
  const isRequest = status === BookingStatus.PENDING;
  switch (event) {
    case SmsMessageKind.SELF_BOOKED:
      return isRequest
        ? BookingMessageKind.REQUESTED
        : BookingMessageKind.BOOKED;
    case SmsMessageKind.SELF_RESCHEDULED:
      return isRequest
        ? BookingMessageKind.MOVE_REQUESTED
        : BookingMessageKind.MOVED;
    case SmsMessageKind.REQUEST_CONFIRMED:
      return BookingMessageKind.CONFIRMED;
    case SmsMessageKind.STAFF_CREATED:
      return BookingMessageKind.STAFF_BOOKED;
    case SmsMessageKind.STAFF_RESCHEDULED:
      return BookingMessageKind.STAFF_MOVED;
    case SmsMessageKind.STAFF_CANCELLED:
      return known === BookingStatus.PENDING
        ? BookingMessageKind.REQUEST_DECLINED
        : BookingMessageKind.STAFF_CANCELLED;
    case SmsMessageKind.SESSION_STAFF_CHANGED:
      return BookingMessageKind.SESSION_STAFF_CHANGED;
    case SmsMessageKind.SESSION_CANCELLED:
      return BookingMessageKind.SESSION_CANCELLED;
    case SmsMessageKind.WAITLIST_ENROLLED:
      return BookingMessageKind.WAITLIST_ENROLLED;
  }
}

/** The same step of the person when the salon has confirmed it before the message went. */
const CONFIRMED_MEANWHILE: Partial<Record<VisitMessageKind, VisitMessageKind>> =
  {
    [BookingMessageKind.REQUESTED]: BookingMessageKind.BOOKED,
    [BookingMessageKind.MOVE_REQUESTED]: BookingMessageKind.MOVED,
  };

/** A screen that takes the place of another one always has something to say: it follows the status. */
export function currentMessageKind(
  kind: VisitMessageKind,
  status: BookingStatus,
): VisitMessageKind {
  return status === BookingStatus.CONFIRMED
    ? (CONFIRMED_MEANWHILE[kind] ?? kind)
    : kind;
}
