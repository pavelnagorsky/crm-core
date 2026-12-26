import { Prisma } from '@prisma/client';

export interface WeekSummaryStaff {
  name: string;
  revenue: Prisma.Decimal;
}
