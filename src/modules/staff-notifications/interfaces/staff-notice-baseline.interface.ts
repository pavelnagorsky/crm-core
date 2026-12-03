import { BookingStatus } from '@prisma/client';

/** `StaffNotification.baseline`: the booking before the first folded change, dates as ISO. */
export interface StaffNoticeBaseline {
  status: BookingStatus;
  startAt: string;
  endAt: string;
  staffUserIds: string[];
  serviceIds: string[];
}
