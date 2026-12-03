import { StaffNoticeSnapshot } from '../../staff-notifications/interfaces/staff-notice-snapshot.interface.js';
import { BookingWithItems } from '../interfaces/booking-with-items.interface.js';

/** The booking before a colleague's change, for staff notifications. */
export function toStaffNoticeSnapshot(
  booking: BookingWithItems,
): StaffNoticeSnapshot {
  return {
    status: booking.status,
    startAt: booking.startAt,
    endAt: booking.endAt,
    staffIds: [...new Set(booking.items.map((item) => item.staffId))],
    serviceIds: booking.items.map((item) => item.serviceId),
  };
}
