import { Prisma } from '@prisma/client';

/** Completed visits of one staff member in a range: the visit part of the staff metrics. */
export interface StaffVisitPerformance {
  staffId: string;
  visits: number;
  clients: number;
  repeatClients: number;
  /** Prices of the member's own services in those visits. */
  revenue: Prisma.Decimal;
}
