import { StaffKind } from '@prisma/client';
import { ReviewableBooking } from '../interfaces/reviewable-booking.interface.js';

/** The masters of a visit, once each. A resource (a table, a room) is not reviewed. */
export function reviewedStaff(
  items: ReviewableBooking['items'],
): { staffId: string; staffName: string }[] {
  const people = items.filter((item) => item.staffKind === StaffKind.PERSON);
  return [
    ...new Map(people.map((item) => [item.staffId, item.staffName])),
  ].map(([staffId, staffName]) => ({ staffId, staffName }));
}
