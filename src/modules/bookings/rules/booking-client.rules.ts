import { HttpStatus } from '@nestjs/common';
import { Booking, Location } from '@prisma/client';
import { actionNow } from '../../../shared/time/action-clock.js';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingStatus } from '../enums/booking-status.enum.js';
import { ClientChangeWay } from '../enums/client-change-way.enum.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ClientBookingWindow } from '../interfaces/client-booking-window.interface.js';
import { ClientChangePolicy } from '../interfaces/client-change-policy.interface.js';

const DAY_MS = 24 * 60 * 60 * 1000;
/** «Опаздываю» makes sense from so long before the visit to so long after its start. */
const LATE_BEFORE_MS = 3 * 60 * 60 * 1000;
export const LATE_AFTER_MS = 30 * 60 * 1000;
const CLIENT_ACCESS_DAYS = 3;
/** Completed visits stay reachable longer so the client can leave and edit a review. */
const CLIENT_COMPLETED_ACCESS_DAYS = 14;

export function clientAccessExpiresAt(
  booking: Pick<Booking, 'endAt' | 'status'>,
): Date {
  const days =
    booking.status === BookingStatus.COMPLETED
      ? CLIENT_COMPLETED_ACCESS_DAYS
      : CLIENT_ACCESS_DAYS;
  return new Date(booking.endAt.getTime() + days * DAY_MS);
}

export function resolveClientRescheduleStart(
  localStart: string,
  timezone: string,
): Date {
  const startAt = TimeUtils.localToUtc(localStart, timezone);
  const parts = TimeUtils.toZonedParts(startAt, timezone);
  const time = [parts.hour, parts.minute, parts.second]
    .map((value) => String(value).padStart(2, '0'))
    .join(':');
  if (`${TimeUtils.zonedDateStr(startAt, timezone)}T${time}` !== localStart)
    throw new AppException(
      ErrorCode.BOOKING_SLOT_UNAVAILABLE,
      HttpStatus.CONFLICT,
    );
  return startAt;
}

/** An upcoming booking the guest could still change, the location policy aside. */
function isClientChangeableState(
  booking: Pick<Booking, 'status' | 'startAt'>,
  now: Date,
): boolean {
  return (
    (booking.status === BookingStatus.PENDING ||
      booking.status === BookingStatus.CONFIRMED) &&
    booking.startAt > now
  );
}

/**
 * The last moment the guest moves or cancels the booking online; null when the location
 * turned guest changes off or the booking is not upcoming any more.
 */
export function clientChangesUntil(
  booking: Pick<Booking, 'status' | 'startAt'>,
  policy: ClientChangePolicy,
  now = actionNow(),
): Date | null {
  if (!policy.clientChangesEnabled || !isClientChangeableState(booking, now))
    return null;
  return new Date(
    booking.startAt.getTime() - policy.clientChangeNoticeMinutes * 60_000,
  );
}

export function canClientManageBooking(
  booking: Pick<Booking, 'status' | 'startAt'>,
  policy: ClientChangePolicy,
  now = actionNow(),
): boolean {
  const until = clientChangesUntil(booking, policy, now);
  return until !== null && until > now;
}

/** Null: there is nothing to change any more. */
export function clientChangeWay(
  booking: Pick<Booking, 'status' | 'startAt'>,
  policy: ClientChangePolicy,
  now = actionNow(),
): ClientChangeWay | null {
  if (!isClientChangeableState(booking, now)) return null;
  return canClientManageBooking(booking, policy, now)
    ? ClientChangeWay.SELF
    : ClientChangeWay.ASK;
}

/** The client may tell the salon that they are late. */
export function canClientBeLate(
  { status, startAt }: Pick<Booking, 'status' | 'startAt'>,
  now = actionNow(),
): boolean {
  const left = startAt.getTime() - now.getTime();
  return (
    (status === BookingStatus.PENDING || status === BookingStatus.CONFIRMED) &&
    left <= LATE_BEFORE_MS &&
    left >= -LATE_AFTER_MS
  );
}

/** 403 for a past or closed booking, 409 when the location policy closed guest changes. */
export function assertClientCanManageBooking(
  booking: Pick<Booking, 'status' | 'startAt'>,
  policy: ClientChangePolicy,
  now = actionNow(),
): void {
  if (!isClientChangeableState(booking, now))
    throw new AppException(
      ErrorCode.BOOKING_CLIENT_ACTION_UNAVAILABLE,
      HttpStatus.FORBIDDEN,
    );
  if (!canClientManageBooking(booking, policy, now))
    throw new AppException(
      ErrorCode.BOOKING_CLIENT_CHANGE_DEADLINE_PASSED,
      HttpStatus.CONFLICT,
    );
}

export function assertClientRescheduleTime(
  startAt: Date,
  location: ClientBookingWindow,
  now = actionNow(),
): void {
  const date = TimeUtils.zonedDateStr(startAt, location.timezone);
  const last = TimeUtils.addDaysStr(
    TimeUtils.zonedDateStr(now, location.timezone),
    location.advanceBookingWindowDays - 1,
  );
  if (
    startAt <= now ||
    startAt.getTime() <
      now.getTime() + location.minimumBookingNoticeMinutes * 60_000 ||
    date > last ||
    startAt.getUTCSeconds() !== 0 ||
    startAt.getUTCMilliseconds() !== 0 ||
    TimeUtils.dateToMinutes(startAt, location.timezone) %
      location.slotIntervalMinutes !==
      0
  ) {
    throw new AppException(
      ErrorCode.BOOKING_SLOT_UNAVAILABLE,
      HttpStatus.CONFLICT,
    );
  }
}

/**
 * The status a guest move leaves: a confirmed visit waits for the salon again when the location
 * confirms online bookings by hand; null keeps the status.
 */
export function statusAfterClientMove(
  booking: Pick<Booking, 'status'>,
  location: Pick<Location, 'isBookingConfirmationRequired'>,
): BookingStatus.PENDING | null {
  return location.isBookingConfirmationRequired &&
    booking.status === BookingStatus.CONFIRMED
    ? BookingStatus.PENDING
    : null;
}
