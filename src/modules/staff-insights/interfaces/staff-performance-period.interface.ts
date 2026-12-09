import { Prisma } from '@prisma/client';
import { StaffVisitPerformance } from '../../bookings/interfaces/staff-visit-performance.interface.js';
import { ProductSalesStaffRow } from '../../orders/aggregates/interfaces/product-sales-staff-row.interface.js';

/** Sources of the staff metrics of one period, by staff id. */
export interface StaffPerformancePeriod {
  visits: Map<string, StaffVisitPerformance>;
  products: Map<string, ProductSalesStaffRow>;
  withoutStaffRevenue: Prisma.Decimal | null;
}
