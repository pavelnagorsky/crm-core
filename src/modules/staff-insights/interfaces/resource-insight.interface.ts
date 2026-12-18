import { Prisma } from '@prisma/client';

/** One resource over a period (docs/resources-rental-tech.md, 8.7). */
export interface ResourceInsight {
  staffId: string;
  name: string;
  /** Minutes of lines of the resource inside its open time. */
  bookedMinutes: number;
  /** Shift of the resource minus blocks, in minutes. */
  openMinutes: number;
  /** 0..100, rounded. */
  load: number;
  revenue: Prisma.Decimal;
  visits: number;
}
