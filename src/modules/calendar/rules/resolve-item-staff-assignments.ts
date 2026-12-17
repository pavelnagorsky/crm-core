import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { BookingItemStaffAssignment } from '../interfaces/booking-item-staff-assignment.interface.js';
import { hasSharedStage } from './stage-layout.js';

/** Resolves only explicit replacements; omitted items keep their saved staff. */
export function resolveItemStaffAssignments(
  items: readonly { id: string; stage: number }[],
  staffId?: string | null,
  assignments?: readonly BookingItemStaffAssignment[] | null,
): Map<string, string> {
  if (staffId && hasSharedStage(items.map((item) => item.stage))) {
    throw new AppException(
      ErrorCode.BOOKING_PARALLEL_STAFF_REQUIRED,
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
    for (const item of items) requested.set(item.id, staffId);
  }
  return requested;
}
