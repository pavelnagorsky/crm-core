import { Prisma } from '@prisma/client';

/** An item of a booking with what the abonement visit sync needs. */
export interface BookingAbonementItem {
  id: string;
  locationId: string;
  startAt: Date;
  abonementAccountId: string | null;
  abonementCounterId: string | null;
  abonementVisitPrice: Prisma.Decimal | null;
  /** NO_SHOW decision of the item: null - none yet. */
  noShowWritesOff: boolean | null;
}
