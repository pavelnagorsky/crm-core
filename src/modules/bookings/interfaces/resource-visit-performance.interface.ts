import { Prisma } from '@prisma/client';

/** Completed visits of one resource in a range: lines of the resource, never lines of people. */
export interface ResourceVisitPerformance {
  staffId: string;
  visits: number;
  /** Prices of the resource's lines in those visits. */
  revenue: Prisma.Decimal;
}
