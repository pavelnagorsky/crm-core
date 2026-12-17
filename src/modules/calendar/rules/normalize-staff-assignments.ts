import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StaffAssignment } from '../interfaces/staff-assignment.interface.js';
import { hasSharedStage } from './stage-layout.js';

/**
 * Staff requested per service: one member for every line (`staffId`), per service
 * (`assignments`) or per line (`manualItems`). One member for two lines of one stage is refused.
 */
export function normalizeStaffAssignments(
  serviceIds: readonly string[],
  stages: readonly number[],
  staffId?: string | null,
  assignments?: readonly StaffAssignment[] | null,
  manualItems: readonly StaffAssignment[] = [],
): Map<string, string> {
  if (staffId && hasSharedStage(stages)) {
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
  const known = new Set(serviceIds);
  const seen = new Set<string>();
  const requested = new Map<string, string>();
  for (const assignment of assignments ?? []) {
    if (!known.has(assignment.serviceId) || seen.has(assignment.serviceId)) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    }
    seen.add(assignment.serviceId);
    if (assignment.staffId)
      requested.set(assignment.serviceId, assignment.staffId);
  }
  for (const item of manualItems) {
    if (!item.staffId) continue;
    if (
      seen.has(item.serviceId) &&
      requested.get(item.serviceId) !== item.staffId
    ) {
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    }
  }
  for (const id of serviceIds) {
    if (staffId && !requested.has(id)) requested.set(id, staffId);
  }
  const explicit = new Set<string>();
  serviceIds.forEach((id, index) => {
    const member = manualItems[index]?.staffId ?? requested.get(id);
    if (!member) return;
    const key = `${stages[index]}:${member}`;
    if (explicit.has(key))
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_OVERLAP,
        HttpStatus.BAD_REQUEST,
      );
    explicit.add(key);
  });
  return requested;
}
