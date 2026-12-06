import { Prisma } from '@prisma/client';

/** What a calculated period does not count for one staff member (written after the calculation). */
export interface UncountedStaffEarnings {
  staffId: string;
  /** Null for a staff member no longer in the location. */
  staffName: string | null;
  amount: Prisma.Decimal;
}
