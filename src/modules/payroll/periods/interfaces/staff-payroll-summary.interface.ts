import { Prisma } from '@prisma/client';
import { StaffLastPaidPayroll } from './staff-last-paid-payroll.interface.js';

export interface StaffPayrollSummary {
  accrued: {
    total: Prisma.Decimal;
    currency: string;
    count: number;
    /** Earnings of the range on days no payroll period covers yet. */
    outsidePeriodCount: number;
  };
  lastPaid: StaffLastPaidPayroll | null;
}
