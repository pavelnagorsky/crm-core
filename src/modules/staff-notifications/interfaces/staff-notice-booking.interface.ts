import { BookingStatus } from '@prisma/client';
import { StaffNoticeBookingItem } from './staff-notice-booking-item.interface.js';

/** A booking as staff notifications read it; deleted ones too. */
export interface StaffNoticeBooking {
  id: string;
  locationId: string;
  status: BookingStatus;
  deleted: boolean;
  startAt: Date;
  endAt: Date;
  clientFirstName: string;
  clientLastName: string;
  items: StaffNoticeBookingItem[];
}
