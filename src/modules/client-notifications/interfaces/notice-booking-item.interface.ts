import { Prisma } from '@prisma/client';

/** A service of the booking, for the email text and its price. */
export interface NoticeBookingItem {
  serviceTitle: string;
  staffName: string;
  customPrice: Prisma.Decimal | null;
  chargedPrice: Prisma.Decimal;
}
