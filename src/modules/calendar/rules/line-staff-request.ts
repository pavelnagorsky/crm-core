import { HttpStatus } from '@nestjs/common';
import { AppException } from '../../../shared/exceptions/app.exception.js';
import { ErrorCode } from '../../../shared/validation/error-codes.enum.js';
import { StaffAssignment } from '../interfaces/staff-assignment.interface.js';
import { StaffLine } from '../interfaces/staff-line.interface.js';
import { personGroup } from './booking-lines.js';

/**
 * The staff member requested for each line (docs/booking-party-api.md), null - any. One member
 * for the visit (`staffId`) and members per service (`assignments`) are the contact's: they go
 * to the client lines, guests get anyone. `manualItems` name the member of a line by its index.
 * One member on two lines of one stage is refused. Several places of a resource are all the
 * contact's (docs/resources-rental-tech.md, 6): online one resource named for them is 400
 * BOOKING_STAFF_PARTY_CONFLICT, the system picks the places. The cabinet names the first place
 * («Стол 1» of the dialog, «+ Ещё стол» adds the others): the named resource goes to the first
 * line of the group, the other places to the ones `manualItems` name or to any free resource.
 */
export function lineStaffRequest(
  lines: readonly StaffLine[],
  staffId?: string | null,
  assignments?: readonly StaffAssignment[] | null,
  manualItems: readonly (StaffAssignment | undefined)[] = [],
  online = true,
): (string | null)[] {
  if (staffId && assignments?.length)
    throw new AppException(
      ErrorCode.BOOKING_STAFF_ASSIGNMENT_CONFLICT,
      HttpStatus.BAD_REQUEST,
    );
  if (online) assertNoPartyStaff(lines, staffId, assignments);
  // The first client line of each group takes the contact's member; more places of a resource
  // in the group are not a second member of the stage.
  const groups = new Set<string>();
  const firstOfGroup = lines.map((line) => {
    if (!line.clientShare) return false;
    const key = personGroup(line);
    if (groups.has(key)) return false;
    groups.add(key);
    return true;
  });
  const clientStages = lines
    .filter((_, index) => firstOfGroup[index])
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
    const own = firstOfGroup[index]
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

/**
 * A resource named for a visit (`staffId`) or a service (`assignments`) while the contact takes
 * several places of that service in a stage (docs/resources-rental-tech.md, 6): each place needs
 * its own resource, so the guest does not pick one.
 */
function assertNoPartyStaff(
  lines: readonly StaffLine[],
  staffId: string | null | undefined,
  assignments: readonly StaffAssignment[] | null | undefined,
): void {
  const named = new Set(
    (assignments ?? []).flatMap((entry) =>
      entry.staffId ? [entry.serviceId] : [],
    ),
  );
  const counts = new Map<string, number>();
  for (const line of lines) {
    if (!line.clientShare || (!staffId && !named.has(line.serviceId))) continue;
    const key = personGroup(line);
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    if (count > 1)
      throw new AppException(
        ErrorCode.BOOKING_STAFF_PARTY_CONFLICT,
        HttpStatus.BAD_REQUEST,
      );
  }
}
