import { Prisma } from '@prisma/client';
import { RevenueKindAmount } from './revenue-kind-amount.interface.js';

export interface AnalyticsRevenue {
  services: Prisma.Decimal;
  products: Prisma.Decimal;
  loyalty: Prisma.Decimal;
  total: Prisma.Decimal;
  visits: number;
  avgCheck: Prisma.Decimal;
  byKind: RevenueKindAmount[];
}
