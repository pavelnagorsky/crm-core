import { Prisma, StaffEarningType } from '@prisma/client';

/** A line, master and day whose rows do not add up to the target: what the sync writes. */
export interface CommissionSyncDifference {
  lineKey: string;
  staffId: string;
  type: StaffEarningType;
  /** The day the commission belongs to, `YYYY-MM-DD`. */
  originalOn: string;
  target: Prisma.Decimal;
  current: Prisma.Decimal;
  delta: Prisma.Decimal;
}
