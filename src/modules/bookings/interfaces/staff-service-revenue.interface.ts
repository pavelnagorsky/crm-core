import { Prisma } from '@prisma/client';

/** What one master earned with one service in completed visits. */
export interface StaffServiceRevenue {
  staffId: string;
  serviceId: string;
  serviceTitle: string;
  revenue: Prisma.Decimal;
}
