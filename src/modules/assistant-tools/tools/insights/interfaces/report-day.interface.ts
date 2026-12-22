import { Prisma } from '@prisma/client';

/** One day of the week report: what is earned and what is booked. */
export interface ReportDay {
  date: string;
  earned: Prisma.Decimal;
  booked: Prisma.Decimal;
}
