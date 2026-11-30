import { Prisma, ProductUnit } from '@prisma/client';

export interface ClientTopItem {
  id: string | null;
  title: string;
  count: Prisma.Decimal;
  unit: ProductUnit | null;
  amount: Prisma.Decimal;
  currency: string;
}
