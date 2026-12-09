import { Prisma } from '@prisma/client';

export interface ClientSpendTotal {
  currency: string;
  total: Prisma.Decimal;
}
