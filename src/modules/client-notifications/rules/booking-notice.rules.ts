import { BookingClientNoticeType, BookingStatus } from '@prisma/client';
import { NOTICE_ACTIVE_STATUSES } from '../constants/client-notification-events.constants.js';
import { BookingNoticeContact } from '../interfaces/booking-notice-contact.interface.js';
import { BookingNoticeSubject } from '../interfaces/booking-notice-subject.interface.js';
import { KnownBooking } from '../interfaces/known-booking.interface.js';
import { eventSendAt } from './sms-night.rules.js';

/**
 * The notice window after a staff change (docs/refactoring-plan.md, D11): lets staff undo a
 * mistaken change, or finish a series of changes, before the client hears of it.
 */
export const CLIENT_NOTICE_DELAY_MS = 2 * 60 * 1000;

/** The end of the undo window of a staff change made at `at`. */
export function noticeCheckAt(at: Date): Date {
  return new Date(at.getTime() + CLIENT_NOTICE_DELAY_MS);
}

/** When a notice of a staff change made at `at` goes to a client without the bot: after the undo window, never at night. */
export function noticeSendAt(at: Date, timezone: string): Date {
  return eventSendAt(noticeCheckAt(at), timezone);
}

function isActive(status: BookingStatus): boolean {
  return NOTICE_ACTIVE_STATUSES.includes(status);
}

/**
 * Whether some channel can carry a message to the client. Which channel is on is decided by the
 * sender, by the settings of the location.
 */
function canReachClient(booking: BookingNoticeContact): boolean {
  return Boolean(booking.clientEmail) || Boolean(booking.clientPhone);
}

/**
 * What to tell the client now: the difference between what they know and the booking as it is.
 * One pure function, so the answer does not depend on which events came in what order (docs/
 * client-notice-state-plan.md, 4.2). `known` null - the client has not heard of the booking.
 * `PENDING -> CONFIRMED` and a restored booking are told by `BookingEventsSubscriber`, not here.
 */
export function noticeFor(
  known: KnownBooking | null,
  now: BookingNoticeSubject,
  at: Date,
): BookingClientNoticeType | null {
  if (now.startAt.getTime() <= at.getTime()) return null;
  if (!known) {
    if (!isActive(now.status) || !now.notifyClient || !canReachClient(now))
      return null;
    // Staff who book a guest of the line out of turn tell it as their own booking.
    return now.fromWaitlist &&
      now.createdByUserId === null &&
      now.status === BookingStatus.CONFIRMED
      ? BookingClientNoticeType.WAITLIST_ENROLLED
      : BookingClientNoticeType.CREATED;
  }
  if (!isActive(known.status)) return null;
  if (now.status === BookingStatus.CANCELLED)
    return BookingClientNoticeType.CANCELLED;
  if (!isActive(now.status) || !now.notifyClient || !canReachClient(now))
    return null;
  if (known.startAt.getTime() !== now.startAt.getTime())
    return BookingClientNoticeType.RESCHEDULED;
  return ledByAnother(known, now)
    ? BookingClientNoticeType.STAFF_CHANGED
    : null;
}

/**
 * Staff confirmed a request (`PENDING -> CONFIRMED`): `BookingEventsSubscriber` tells the client at once
 * (the CONFIRMED email and the REQUEST_CONFIRMED SMS, as the location sends them) while the visit is ahead.
 */
export function confirmationIsTold(
  before: BookingStatus,
  now: BookingNoticeContact & { status: BookingStatus },
  at: Date,
): boolean {
  return (
    before === BookingStatus.PENDING &&
    now.status === BookingStatus.CONFIRMED &&
    now.startAt.getTime() > at.getTime() &&
    canReachClient(now)
  );
}

/** A group is joined for the person who leads it; a visit of its own changes staff silently. */
function ledByAnother(known: KnownBooking, now: BookingNoticeSubject): boolean {
  if (!now.groupSessionId || !known.staffIds) return false;
  const { staffIds } = known;
  return now.items.some(({ staffId }) => !staffIds.includes(staffId));
}
