import { BookingStatus } from '@prisma/client';

/** A booking as a colleague's change found it, from `bookings`. */
export interface StaffNoticeSnapshot {
  status: BookingStatus;
  startAt: Date;
  endAt: Date;
  staffIds: string[];
  serviceIds: string[];
}
