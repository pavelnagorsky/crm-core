import { PayrollPeriodStatus } from '@prisma/client';

/** A payroll period covering a day, as the placement policy reads it. */
export interface CoveringPayrollPeriod {
  status: PayrollPeriodStatus;
  endDate: Date;
}
