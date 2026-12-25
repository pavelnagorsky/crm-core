import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingItemStaffAssignment } from '../interfaces/booking-item-staff-assignment.interface.js';
import { hasSharedStage } from './stage-layout.js';

/** The lines one member for the visit takes: those of the contact; null when two of them go at once. */
export function visitStaffLines<
  T extends { stage: number; clientShare: boolean },
>(items: readonly T[]): T[] | null {
  const own = items.filter((item) => item.clientShare);
  return hasSharedStage(own.map((item) => item.stage)) ? null : own;
}

/**
 * Resolves only explicit replacements; omitted items keep their saved staff. One member for
 * the visit (`staffId`) takes the contact's lines; it cannot take two lines of one stage.
 */
export function resolveItemStaffAssignments(
  items: readonly { id: string; stage: number; clientShare: boolean }[],
  staffId?: string | null,
  assignments?: readonly BookingItemStaffAssignment[] | null,
): Map<string, string> {
  const own = visitStaffLines(items);
  if (staffId && !own) {
    throw new AppException(
      ErrorCode.BOOKING_STAFF_ASSIGNMENT_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  }
  if (staffId && assignments?.length) {
    throw new AppException(
      ErrorCode.BOOKING_STAFF_ASSIGNMENT_CONFLICT,
      HttpStatus.BAD_REQUEST,
    );
  }
  const known = new Set(items.map((item) => item.id));
  const requested = new Map<string, string>();
  for (const assignment of assignments ?? []) {
    if (
      !known.has(assignment.bookingItemId) ||
      requested.has(assignment.bookingItemId)
    ) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    requested.set(assignment.bookingItemId, assignment.staffId);
  }
  if (staffId) {
    for (const item of own ?? []) requested.set(item.id, staffId);
  }
  return requested;
}
