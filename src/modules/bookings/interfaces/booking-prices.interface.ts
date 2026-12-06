import { Prisma } from '@prisma/client';

/** A booking with only what its charged total needs. */
export interface BookingPrices {
  id: string;
  items: {
    customPrice: Prisma.Decimal | null;
    chargedPrice: Prisma.Decimal;
  }[];
}
