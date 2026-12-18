import { BookingStatus, StaffKind } from '@prisma/client';

/** A booking with its masters as staff notifications read it; deleted ones too. */
export interface BookingStaffNoticeRow {
  id: string;
  locationId: string;
  status: BookingStatus;
  deletedAt: Date | null;
  startAt: Date;
  endAt: Date;
  clientFirstName: string;
  clientLastName: string;
  items: {
    staffId: string;
    staffName: string;
    staffKind: StaffKind;
    staffUserId: string | null;
    serviceId: string;
    serviceTitle: string;
    stage: number;
  }[];
}
