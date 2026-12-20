import { HttpStatus } from '@nestjs/common';
import { GroupSession, GroupSessionStatus } from '@prisma/client';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { PUBLIC_SEATS_MAX } from '../../calendar/constants/party.constants.js';
import { UpdateBookingDto } from '../dto/update-booking.dto.js';
import { ClientBookingWindow } from '../interfaces/client-booking-window.interface.js';
import { editsComposition } from './booking-composition.rules.js';
import { editMovesBooking } from './booking-price-patches.rules.js';

/**
 * A seat in a group session: the session holds the time and the staff member, so the booking
 * skips the choice of staff and the checks of their time (docs/companies-groups-tech.md, 4.2).
 */
export function isSessionParticipant<
  T extends { groupSessionId: string | null },
>(booking: T): booking is T & { groupSessionId: string } {
  return booking.groupSessionId !== null;
}

/** 409 BOOKING_GROUP_PARTICIPANT_LOCKED: a participant has no time of their own to choose. */
export function assertNotInSession(booking: {
  groupSessionId: string | null;
}): void {
  if (isSessionParticipant(booking)) throw participantLocked();
}

/** 409 BOOKING_GROUP_PARTICIPANT_LOCKED: an edit of what the session decides. */
export function assertParticipantEdit(
  booking: { groupSessionId: string | null },
  dto: UpdateBookingDto,
): void {
  if (
    isSessionParticipant(booking) &&
    (editMovesBooking(dto) ||
      editsComposition(dto) ||
      dto.isCustomTime === true)
  )
    throw participantLocked();
}

function participantLocked(): AppException {
  return new AppException(
    ErrorCode.BOOKING_GROUP_PARTICIPANT_LOCKED,
    HttpStatus.CONFLICT,
  );
}

/** Seats of one booking: what the service allows, online also at most PUBLIC_SEATS_MAX. */
export function seatsLimit(
  seatsPerBooking: number | null,
  cabinet: boolean,
): number {
  const allowed = seatsPerBooking ?? 1;
  return cabinet ? allowed : Math.min(allowed, PUBLIC_SEATS_MAX);
}

/** 400 BOOKING_PARTY_NOT_ALLOWED over the limit of one booking. */
export function assertSeatsAllowed(
  seats: number,
  seatsPerBooking: number | null,
  cabinet: boolean,
): void {
  if (seats > seatsLimit(seatsPerBooking, cabinet))
    throw new AppException(
      ErrorCode.BOOKING_PARTY_NOT_ALLOWED,
      HttpStatus.BAD_REQUEST,
    );
}

/** A guest may book it: scheduled, opened, after the shortest notice and inside the booking window. */
export function isSessionOpenOnline(
  session: Pick<GroupSession, 'status' | 'openedAt' | 'startAt'>,
  window: Omit<ClientBookingWindow, 'slotIntervalMinutes'>,
  now: Date,
): boolean {
  const last = TimeUtils.addDaysStr(
    TimeUtils.zonedDateStr(now, window.timezone),
    window.advanceBookingWindowDays - 1,
  );
  return (
    session.status === GroupSessionStatus.SCHEDULED &&
    session.openedAt !== null &&
    session.startAt > now &&
    session.startAt.getTime() >=
      now.getTime() + window.minimumBookingNoticeMinutes * 60_000 &&
    TimeUtils.zonedDateStr(session.startAt, window.timezone) <= last
  );
}

/** The fields the lines and the price of a participant were prepared by are still the same. */
export function isSameVisit(a: GroupSession, b: GroupSession): boolean {
  return (
    a.serviceId === b.serviceId &&
    a.staffId === b.staffId &&
    a.startAt.getTime() === b.startAt.getTime() &&
    a.endAt.getTime() === b.endAt.getTime()
  );
}

export function sessionMinutes(
  session: Pick<GroupSession, 'startAt' | 'endAt'>,
): number {
  return (session.endAt.getTime() - session.startAt.getTime()) / 60_000;
}
