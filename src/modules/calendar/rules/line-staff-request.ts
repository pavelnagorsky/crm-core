import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StaffAssignment } from '../interfaces/staff-assignment.interface.js';
import { StaffLine } from '../interfaces/staff-line.interface.js';

/**
 * The staff member requested for each line (docs/booking-party-api.md), null - any. One member
 * for the visit (`staffId`) and members per service (`assignments`) are the contact's: they go
 * to the client lines, guests get anyone. `manualItems` name the member of a line by its index.
 * One member on two lines of one stage is refused.
 */
export function lineStaffRequest(
  lines: readonly StaffLine[],
  staffId?: string | null,
  assignments?: readonly StaffAssignment[] | null,
  manualItems: readonly (StaffAssignment | undefined)[] = [],
): (string | null)[] {
  if (staffId && assignments?.length)
    throw new AppException(
      ErrorCode.BOOKING_STAFF_ASSIGNMENT_CONFLICT,
      HttpStatus.BAD_REQUEST,
    );
  const clientStages = lines
    .filter((line) => line.clientShare)
    .map((line) => line.stage);
  if (staffId && new Set(clientStages).size < clientStages.length)
    throw new AppException(
      ErrorCode.BOOKING_STAFF_ASSIGNMENT_INVALID,
      HttpStatus.BAD_REQUEST,
    );
  const known = new Set(lines.map((line) => line.serviceId));
  const byService = new Map<string, string>();
  const seen = new Set<string>();
  for (const assignment of assignments ?? []) {
    if (!known.has(assignment.serviceId) || seen.has(assignment.serviceId))
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_INVALID,
        HttpStatus.BAD_REQUEST,
      );
    seen.add(assignment.serviceId);
    if (assignment.staffId)
      byService.set(assignment.serviceId, assignment.staffId);
  }
  const requested = lines.map((line, index) => {
    const own = line.clientShare
      ? (byService.get(line.serviceId) ?? staffId ?? null)
      : null;
    const named = manualItems[index]?.staffId ?? null;
    if (named && own && named !== own)
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
    return named ?? own;
  });
  const taken = new Set<string>();
  requested.forEach((member, index) => {
    if (!member) return;
    const key = `${lines[index].stage}:${member}`;
    if (taken.has(key))
      throw new AppException(
        ErrorCode.BOOKING_STAFF_ASSIGNMENT_OVERLAP,
        HttpStatus.BAD_REQUEST,
      );
    taken.add(key);
  });
  return requested;
}
