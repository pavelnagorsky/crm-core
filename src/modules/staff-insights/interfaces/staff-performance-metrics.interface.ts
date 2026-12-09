import { Prisma } from '@prisma/client';

/** Metrics of one staff member for one period (R9 of the cabinet redesign). */
export interface StaffPerformanceMetrics {
  /** The member's services in completed visits plus the products the member sold. */
  revenue: Prisma.Decimal;
  visits: number;
  clients: number;
  repeatClients: number;
  /** Whole percent of repeat clients among the clients, 0 without clients. */
  repeatClientsPercent: number;
}
