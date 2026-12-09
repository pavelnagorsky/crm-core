import { Prisma } from '@prisma/client';

/** The latest paid period a staff member has a result in. */
export interface StaffLastPaidPayroll {
  periodId: string;
  name: string | null;
  startDate: Date;
  endDate: Date;
  paidAt: Date;
  total: Prisma.Decimal;
}
