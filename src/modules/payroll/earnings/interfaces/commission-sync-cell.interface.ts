import { Prisma, StaffEarning } from '@prisma/client';
import { CommissionTarget } from './commission-target.interface.js';

/** One cell of a source line in the sync: a master and the day the commission belongs to. */
export interface CommissionSyncCell {
  staffId: string;
  /** `YYYY-MM-DD`. */
  originalOn: string;
  current: Prisma.Decimal;
  target: Prisma.Decimal;
  targetOf: CommissionTarget | null;
  /** The first row of the cell: plan and rate of a row that takes the cell to 0. */
  sample: StaffEarning | null;
}
