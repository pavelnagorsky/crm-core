import { Prisma } from '@prisma/client';

/**
 * One correction the payroll sync would write to an open period for a closed day, summed by
 * master, the day it lands on and the day it corrects.
 */
export interface PayrollCorrectionPreview {
  staffId: string;
  staffName: string;
  /** Signed: a minus takes commission back. */
  amount: Prisma.Decimal;
  /** `YYYY-MM-DD`: the first open day the correction lands on. */
  placedOn: string;
  /** `YYYY-MM-DD`: the closed day the commission belongs to. */
  correctsEarnedOn: string;
}
