import { Prisma } from '@prisma/client';

/** A service several businesses do, by its name. */
export interface PopularService {
  /** The name most lines carry. */
  title: string;
  businesses: number;
  bookings: number;
  /** Of the currency most lines have: currencies never mix. */
  currency: string;
  averagePrice: Prisma.Decimal;
}
