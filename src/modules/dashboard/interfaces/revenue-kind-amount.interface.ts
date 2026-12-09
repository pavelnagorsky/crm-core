import { Prisma } from '@prisma/client';
import { RevenueSaleType } from '../enums/revenue-sale-type.enum.js';

export interface RevenueKindAmount {
  kind: RevenueSaleType;
  revenue: Prisma.Decimal;
}
