import { StaffKind } from '@prisma/client';
import { BookingLinePerformer } from '../interfaces/booking-line-performer.interface.js';

/** The seller of a visit line: the person who did it. A resource (a table, a room) sells nothing. */
export function bookingLineSeller(item: BookingLinePerformer): {
  sellerStaffId: string | null;
  sellerName: string | null;
} {
  if (item.staffKind === StaffKind.RESOURCE)
    return { sellerStaffId: null, sellerName: null };
  return { sellerStaffId: item.staffId, sellerName: item.staffName };
}
