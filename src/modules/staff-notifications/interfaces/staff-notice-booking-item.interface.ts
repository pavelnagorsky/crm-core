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
  /** Guests on a resource line (docs/resources-rental-tech.md, 6), 1 elsewhere. */
  people: number;
  serviceDuration: number;
  /** An hourly line: the text shows its length. */
  hourly: boolean;
}
