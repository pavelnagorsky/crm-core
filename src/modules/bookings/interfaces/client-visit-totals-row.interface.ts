import { Prisma } from '@prisma/client';

export interface ClientVisitTotalsRow {
  clientId: string;
  firstName: string;
  lastName: string;
  visits: number;
  revenue: Prisma.Decimal;
  lastVisitAt: Date;
}
