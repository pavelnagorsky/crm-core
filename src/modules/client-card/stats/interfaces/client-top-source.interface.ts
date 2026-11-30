import { Prisma, ProductUnit } from '@prisma/client';

/** A service, staff member or product of one location, before the brand-wide merge. */
export interface ClientTopSource {
  id: string | null;
  title: string;
  unit: ProductUnit | null;
  locationId: string;
  count: Prisma.Decimal;
  amount: Prisma.Decimal;
  lastAt: Date;
}
