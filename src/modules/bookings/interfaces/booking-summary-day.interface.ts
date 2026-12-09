import { Prisma } from '@prisma/client';

export interface BookingSummaryDay {
  date: string;
  count: number;
  servicesTotal: Prisma.Decimal;
}
