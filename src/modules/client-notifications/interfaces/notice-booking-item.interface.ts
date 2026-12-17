import { Prisma } from '@prisma/client';

/** A service of the booking, for the email text and its price. */
export interface NoticeBookingItem {
  serviceTitle: string;
  /** Stage of the visit: equal titles of one stage glue into one text line. */
  stage: number;
  staffName: string;
  customPrice: Prisma.Decimal | null;
  chargedPrice: Prisma.Decimal;
}
