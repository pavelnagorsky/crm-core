import { StaffKind } from '@prisma/client';
import { linesOfKind } from '../../staff/rules/performer-lines.rules.js';
import { ReviewableBooking } from '../interfaces/reviewable-booking.interface.js';

/** The masters of a visit, once each. A resource (a table, a room) is not reviewed. */
export function reviewedStaff(
  items: ReviewableBooking['items'],
): { staffId: string; staffName: string }[] {
  const people = linesOfKind(items, StaffKind.PERSON);
  return [...new Map(people.map((item) => [item.staffId, item.staffName]))].map(
    ([staffId, staffName]) => ({ staffId, staffName }),
  );
}
