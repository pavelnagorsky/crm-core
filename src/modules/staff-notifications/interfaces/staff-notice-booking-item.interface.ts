import { StaffKind } from '@prisma/client';

export interface StaffNoticeBookingItem {
  staffId: string;
  staffName: string;
  staffKind: StaffKind;
  /** The account of the staff member; null when they have none. */
  staffUserId: string | null;
  serviceId: string;
  serviceTitle: string;
  /** Stage of the visit: equal titles of one stage are one service for several people. */
  stage: number;
}
