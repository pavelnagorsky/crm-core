import { Prisma } from '@prisma/client';

export interface Money {
  currency: string;
  amount: Prisma.Decimal;
}
