import { Prisma } from '@prisma/client';

/** What a line should have earned a master in total. */
export interface CommissionTarget {
  staffId: string;
  amount: Prisma.Decimal;
  /** What a percent is taken from; null for a rate in money. */
  base: Prisma.Decimal | null;
  /** The bonus share taken out of the base; null - the plan does not exclude it or there is none. */
  bonusPaidAmount: Prisma.Decimal | null;
  ratePercent: Prisma.Decimal | null;
  /** A rate in money and what it is paid for; null for a percent. */
  rateAmount: Prisma.Decimal | null;
  quantity: Prisma.Decimal | null;
  planId: string;
}
