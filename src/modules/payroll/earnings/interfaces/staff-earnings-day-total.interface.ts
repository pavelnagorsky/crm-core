import { Prisma } from '@prisma/client';

/** Earnings of one staff member on one location day. */
export interface StaffEarningsDayTotal {
  /** `YYYY-MM-DD`. */
  day: string;
  total: Prisma.Decimal;
  count: number;
}
