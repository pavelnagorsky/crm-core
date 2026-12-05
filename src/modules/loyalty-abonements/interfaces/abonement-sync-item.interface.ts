import { Prisma } from '@prisma/client';

/** A booking item as the visit sync sees it. */
export interface AbonementSyncItem {
  id: string;
  accountId: string | null;
  counterId: string | null;
  visitPrice: Prisma.Decimal | null;
  locationId: string;
  startAt: Date;
  /** NO_SHOW decision of the item: null - none yet. */
  noShowWritesOff: boolean | null;
}
