import { Prisma } from '@prisma/client';
import { StaffPerformanceRow } from './staff-performance-row.interface.js';

export interface StaffPerformance {
  currency: string;
  rows: StaffPerformanceRow[];
  /**
   * Revenue of the period that belongs to no staff member: products without a seller and the
   * loyalty adjustment. With the rows it adds up to the analytics revenue of the location.
   * Null when the request narrows the staff.
   */
  withoutStaffRevenue: Prisma.Decimal | null;
}
