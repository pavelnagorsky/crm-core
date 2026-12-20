import { Prisma, StaffKind } from '@prisma/client';

/** A service of the booking, for the email text and its price. */
export interface NoticeBookingItem {
  staffId: string;
  serviceTitle: string;
  /** Stage of the visit: equal titles of one stage glue into one text line. */
  stage: number;
  staffName: string;
  staffKind: StaffKind;
  /** Guests on a resource line (docs/resources-rental-tech.md, 6), 1 elsewhere. */
  people: number;
  serviceDuration: number;
  /** An hourly line: the text shows its length («Сауна · 2 ч»). */
  hourly: boolean;
  customPrice: Prisma.Decimal | null;
  chargedPrice: Prisma.Decimal;
}
