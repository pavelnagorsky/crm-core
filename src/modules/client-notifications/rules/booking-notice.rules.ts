import { BookingClientNoticeType, BookingStatus } from '@prisma/client';
import { NOTICE_ACTIVE_STATUSES } from '../constants/client-notification-events.constants.js';
import { BookingNoticeBefore } from '../interfaces/booking-notice-before.interface.js';
import { BookingNoticeContact } from '../interfaces/booking-notice-contact.interface.js';
import { BookingNoticeState } from '../interfaces/booking-notice-state.interface.js';
import { BookingNoticeSubject } from '../interfaces/booking-notice-subject.interface.js';
import { eventSendAt } from './sms-night.rules.js';

/**
 * The notice window after a staff change (docs/refactoring-plan.md, D11): lets staff undo a
 * mistaken change, or finish a series of changes, before the client hears of it. Each function
 * gives the pending notice after one change; null means nothing is pending.
 */
export const CLIENT_NOTICE_DELAY_MS = 2 * 60 * 1000;

/** When a notice of a staff change made at `at` goes out: after the undo window, never at night. */
export function noticeSendAt(at: Date, timezone: string): Date {
  return eventSendAt(new Date(at.getTime() + CLIENT_NOTICE_DELAY_MS), timezone);
}

/**
 * Whether a message can still reach the client: the visit is ahead and some channel may carry
 * it. Email needs the location switch and an address; SMS settings are checked when it is sent.
 */
function canReachClient(
  contact: BookingNoticeContact,
  emailEnabled: boolean,
  now: Date,
): boolean {
  return (
    contact.startAt.getTime() > now.getTime() &&
    ((emailEnabled && Boolean(contact.clientEmail)) ||
      Boolean(contact.clientPhone))
  );
}

function isActive(status: BookingStatus): boolean {
  return NOTICE_ACTIVE_STATUSES.includes(status);
}

/** The confirmation of a booking staff just created. */
export function createdNotice(
  booking: BookingNoticeSubject,
  emailEnabled: boolean,
  now: Date,
  sendAt: Date,
): BookingNoticeState | null {
  if (
    !booking.notifyClient ||
    !isActive(booking.status) ||
    !canReachClient(booking, emailEnabled, now)
  )
    return null;
  return {
    type: BookingClientNoticeType.CREATED,
    sendAt,
    fromStartAt: null,
    fromTotal: null,
  };
}

/**
 * The pending notice after staff moved the booking. A pending creation notice absorbs the move
 * and goes out later with the final time. A series of moves sends one notice from the first
 * start, and moving back to it sends nothing. The services total at the first start is kept
 * for the "was" price, in case the series changes it.
 */
export function staffMovedNotice(
  pending: BookingNoticeState | null,
  before: BookingNoticeBefore,
  after: BookingNoticeSubject,
  emailEnabled: boolean,
  now: Date,
  sendAt: Date,
): BookingNoticeState | null {
  if (pending?.type === BookingClientNoticeType.CREATED)
    return { ...pending, sendAt };
  if (after.startAt.getTime() === before.startAt.getTime()) return pending;
  const fromStartAt = pending?.fromStartAt ?? before.startAt;
  if (
    !after.notifyClient ||
    !isActive(before.status) ||
    !canReachClient(after, emailEnabled, now) ||
    after.startAt.getTime() === fromStartAt.getTime()
  )
    return null;
  return {
    type: BookingClientNoticeType.RESCHEDULED,
    sendAt,
    fromStartAt,
    fromTotal: pending?.fromStartAt
      ? (pending.fromTotal ?? null)
      : before.servicesTotal,
  };
}

/**
 * The pending notice after staff cancelled the booking. A booking whose creation notice is
 * still pending is unknown to the client: nothing is sent. A pending move becomes the
 * cancellation; its first start is kept, so restoring the booking brings the move back.
 * The per-booking opt-out covers creation and moves only.
 */
export function staffCancelledNotice(
  pending: BookingNoticeState | null,
  before: Omit<BookingNoticeSubject, 'notifyClient'>,
  emailEnabled: boolean,
  now: Date,
  sendAt: Date,
): BookingNoticeState | null {
  if (
    pending?.type === BookingClientNoticeType.CREATED ||
    !isActive(before.status) ||
    !canReachClient(before, emailEnabled, now)
  )
    return null;
  return {
    type: BookingClientNoticeType.CANCELLED,
    sendAt,
    fromStartAt: pending?.fromStartAt ?? null,
    fromTotal: pending?.fromTotal ?? null,
  };
}

/**
 * Staff restored a cancelled booking before the cancellation went out: the client is not told
 * of it. A move pending before the cancellation is sent instead.
 */
export function restoredNotice(
  pending: BookingNoticeState | null,
  startAt: Date,
): BookingNoticeState | null {
  if (pending?.type !== BookingClientNoticeType.CANCELLED) return pending;
  if (
    pending.fromStartAt === null ||
    pending.fromStartAt.getTime() === startAt.getTime()
  )
    return null;
  return { ...pending, type: BookingClientNoticeType.RESCHEDULED };
}

/** The client moved the booking and is told at once, so a pending staff move notice is dropped. */
export function clientMovedNotice(
  pending: BookingNoticeState | null,
): BookingNoticeState | null {
  return pending?.type === BookingClientNoticeType.RESCHEDULED ? null : pending;
}

/**
 * Checked when the notice is due, by the booking then: what to tell the client, or null.
 * Channels (email and SMS switches, address, phone) are decided by the sender.
 */
export function noticeToSend(
  notice: BookingNoticeState,
  booking: Pick<BookingNoticeSubject, 'status' | 'notifyClient' | 'startAt'>,
  now: Date,
): BookingClientNoticeType | null {
  if (booking.startAt.getTime() <= now.getTime()) return null;
  switch (notice.type) {
    case BookingClientNoticeType.CREATED:
      return booking.notifyClient && isActive(booking.status)
        ? BookingClientNoticeType.CREATED
        : null;
    case BookingClientNoticeType.RESCHEDULED:
      return booking.notifyClient &&
        isActive(booking.status) &&
        notice.fromStartAt !== null &&
        notice.fromStartAt.getTime() !== booking.startAt.getTime()
        ? BookingClientNoticeType.RESCHEDULED
        : null;
    case BookingClientNoticeType.CANCELLED:
      return booking.status === BookingStatus.CANCELLED
        ? BookingClientNoticeType.CANCELLED
        : null;
  }
}
