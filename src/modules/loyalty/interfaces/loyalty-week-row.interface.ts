import { Prisma } from '@prisma/client';

/** Sold and redeemed money of one week of the journal; weeks without movement are absent. */
export interface LoyaltyWeekRow {
  /** Start of the week in the location zone. */
  bucket: Date;
  sold: Prisma.Decimal;
  redeemed: Prisma.Decimal;
}
