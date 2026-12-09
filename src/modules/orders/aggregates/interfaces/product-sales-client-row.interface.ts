import { Prisma } from '@prisma/client';

export interface ProductSalesClientRow {
  clientId: string;
  revenue: Prisma.Decimal;
}
