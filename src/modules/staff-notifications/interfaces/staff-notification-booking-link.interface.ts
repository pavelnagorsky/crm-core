import { StaffNotificationLinkType } from '../enums/staff-notification-link-type.enum.js';

export interface StaffNotificationBookingLink {
  type: StaffNotificationLinkType.BOOKING;
  locationId: string;
  bookingId: string;
}
