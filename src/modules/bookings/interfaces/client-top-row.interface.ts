import { Prisma } from '@prisma/client';

/** A service or a staff member of the completed visits of a client in one location. */
export interface ClientTopRow {
  id: string;
  title: string;
  locationId: string;
  count: number;
  amount: Prisma.Decimal;
  lastAt: Date;
}
