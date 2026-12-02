import { Booking, BookingItem, ClientNoticeType } from '@prisma/client';
import { eventSendAt } from '../../client-notifications/rules/sms-night.rules.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { ClientNoticeBooking } from '../interfaces/client-notice-booking.interface.js';
import { ClientNoticeContact } from '../interfaces/client-notice-contact.interface.js';
import { ClientNoticeState } from '../interfaces/client-notice-state.interface.js';
import { ACTIVE_BOOKING_STATUSES } from './booking-cron.rules.js';
import { servicesTotal } from './booking-services-total.rules.js';

/** Lets staff undo a mistaken change, or finish a series of changes, before the client hears of it. */
export const CLIENT_NOTICE_DELAY_MS = 2 * 60 * 1000;

export const NO_CLIENT_NOTICE: ClientNoticeState = {
  clientNoticeAt: null,
  clientNoticeType: null,
  clientNoticeFromStartAt: null,
  clientNoticeFromTotal: null,
};

/** When a notice of a staff change goes out: after the undo window, never at night. */
export function clientNoticeSendAt(now: Date, timezone: string): Date {
  return eventSendAt(
    new Date(now.getTime() + CLIENT_NOTICE_DELAY_MS),
    timezone,
  );
}

/**
 * Whether a message can still reach the client: the visit is ahead and some channel may carry
 * it. Email needs the location switch and an address; SMS settings are checked when it is sent.
 */
function canReachClient(
  booking: ClientNoticeContact,
  emailEnabled: boolean,
  now: Date,
): boolean {
  return (
    booking.startAt.getTime() > now.getTime() &&
    ((emailEnabled && Boolean(booking.clientEmail)) ||
      Boolean(booking.clientPhone))
  );
}

function isActive(status: string): boolean {
  return ACTIVE_BOOKING_STATUSES.includes(status as BookingStatus);
}

/** The confirmation for a booking staff just created. */
export function createdClientNotice(
  booking: Omit<ClientNoticeBooking, keyof ClientNoticeState>,
  emailEnabled: boolean,
  now: Date,
  sendAt: Date,
): ClientNoticeState {
  if (
    !booking.notifyClient ||
    !isActive(booking.status) ||
    !canReachClient(booking, emailEnabled, now)
  )
    return NO_CLIENT_NOTICE;
  return {
    clientNoticeAt: sendAt,
    clientNoticeType: ClientNoticeType.CREATED,
    clientNoticeFromStartAt: null,
    clientNoticeFromTotal: null,
  };
}

/**
 * The pending notice after staff moved the booking. A pending creation notice absorbs the move
 * and goes out later with the final time. A series of moves sends one notice from the first
 * start, and moving back to it sends nothing. The services total at the first start is kept
 * for the "was" price, in case the series changes it.
 */
export function staffRescheduleClientNotice(
  old: ClientNoticeBooking & {
    items: readonly Pick<BookingItem, 'customPrice' | 'chargedPrice'>[];
  },
  next: Pick<Booking, 'startAt' | 'clientEmail' | 'clientPhone'>,
  emailEnabled: boolean,
  now: Date,
  sendAt: Date,
): ClientNoticeState {
  if (old.clientNoticeType === ClientNoticeType.CREATED)
    return { ...pendingState(old), clientNoticeAt: sendAt };
  if (next.startAt.getTime() === old.startAt.getTime())
    return pendingState(old);
  const fromStartAt = old.clientNoticeFromStartAt ?? old.startAt;
  if (
    !old.notifyClient ||
    !isActive(old.status) ||
    !canReachClient(next, emailEnabled, now) ||
    next.startAt.getTime() === fromStartAt.getTime()
  )
    return NO_CLIENT_NOTICE;
  return {
    clientNoticeAt: sendAt,
    clientNoticeType: ClientNoticeType.RESCHEDULED,
    clientNoticeFromStartAt: fromStartAt,
    clientNoticeFromTotal:
      old.clientNoticeFromStartAt === null
        ? servicesTotal(old.items)
        : old.clientNoticeFromTotal,
  };
}

/**
 * The pending notice after staff cancelled the booking. A booking whose creation notice is
 * still pending is unknown to the client: nothing is sent. A pending move becomes the
 * cancellation; its first start is kept, so restoring the booking brings the move back.
 * The per-booking opt-out covers creation and moves only, as before.
 */
export function staffCancelClientNotice(
  old: ClientNoticeBooking,
  emailEnabled: boolean,
  now: Date,
  sendAt: Date,
): ClientNoticeState {
  if (
    old.clientNoticeType === ClientNoticeType.CREATED ||
    !isActive(old.status) ||
    !canReachClient(old, emailEnabled, now)
  )
    return NO_CLIENT_NOTICE;
  return {
    clientNoticeAt: sendAt,
    clientNoticeType: ClientNoticeType.CANCELLED,
    clientNoticeFromStartAt: old.clientNoticeFromStartAt,
    clientNoticeFromTotal: old.clientNoticeFromTotal,
  };
}

/**
 * Staff restored a cancelled booking before the cancellation went out: the client is not told
 * of it. A move pending before the cancellation is sent instead.
 */
export function restoredClientNotice(
  notice: ClientNoticeState,
  startAt: Date,
): ClientNoticeState {
  if (notice.clientNoticeType !== ClientNoticeType.CANCELLED)
    return pendingState(notice);
  if (
    notice.clientNoticeFromStartAt === null ||
    notice.clientNoticeFromStartAt.getTime() === startAt.getTime()
  )
    return NO_CLIENT_NOTICE;
  return {
    ...pendingState(notice),
    clientNoticeType: ClientNoticeType.RESCHEDULED,
  };
}

/** The client moved the booking and is told at once, so a pending staff move notice is dropped. */
export function clientRescheduleClientNotice(
  old: ClientNoticeState,
): ClientNoticeState {
  return old.clientNoticeType === ClientNoticeType.RESCHEDULED
    ? NO_CLIENT_NOTICE
    : pendingState(old);
}

/**
 * Rechecked when the cron sends, by the state of the booking then: what to tell the client,
 * or null. Channels (email and SMS switches, address, phone) are decided by the caller.
 */
export function clientNoticeToSend(
  booking: ClientNoticeBooking,
  now: Date,
): ClientNoticeType | null {
  if (booking.startAt.getTime() <= now.getTime()) return null;
  switch (booking.clientNoticeType) {
    case ClientNoticeType.CREATED:
      return booking.notifyClient && isActive(booking.status)
        ? ClientNoticeType.CREATED
        : null;
    case ClientNoticeType.RESCHEDULED:
      return booking.notifyClient &&
        isActive(booking.status) &&
        booking.clientNoticeFromStartAt !== null &&
        booking.clientNoticeFromStartAt.getTime() !== booking.startAt.getTime()
        ? ClientNoticeType.RESCHEDULED
        : null;
    case ClientNoticeType.CANCELLED:
      return booking.status === BookingStatus.CANCELLED
        ? ClientNoticeType.CANCELLED
        : null;
    default:
      return null;
  }
}

function pendingState(booking: ClientNoticeState): ClientNoticeState {
  return {
    clientNoticeAt: booking.clientNoticeAt,
    clientNoticeType: booking.clientNoticeType,
    clientNoticeFromStartAt: booking.clientNoticeFromStartAt,
    clientNoticeFromTotal: booking.clientNoticeFromTotal,
  };
}
