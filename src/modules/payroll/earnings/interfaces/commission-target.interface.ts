import { Prisma } from '@prisma/client';

/** What a line should have earned a master in total. */
export interface CommissionTarget {
  staffId: string;
  amount: Prisma.Decimal;
  base: Prisma.Decimal;
  /** The bonus share taken out of the base; null - the plan does not exclude it or there is none. */
  bonusPaidAmount: Prisma.Decimal | null;
  ratePercent: Prisma.Decimal;
  planId: string;
}
