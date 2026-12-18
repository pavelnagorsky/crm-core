import { StaffKind } from '@prisma/client';
import { VisitItemName } from '../../bookings/interfaces/visit-item-name.interface.js';

/**
 * The master of a visit for `{staff}` and the repeat link: the first person line. A visit only on a table or
 * a room has none, then the text value is empty and the link carries no staff.
 */
export function firstPersonItem(items: readonly VisitItemName[]): VisitItemName | undefined {
  return items.find((item) => item.staffKind === StaffKind.PERSON);
}
