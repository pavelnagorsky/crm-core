import { Prisma } from '@prisma/client';

/** What a line should have earned a master in total. */
export interface CommissionTarget {
  staffId: string;
  amount: Prisma.Decimal;
  base: Prisma.Decimal;
  ratePercent: Prisma.Decimal;
  planId: string;
}
