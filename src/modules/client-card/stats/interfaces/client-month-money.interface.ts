import { Prisma } from '@prisma/client';

export interface ClientMonthMoney {
  currency: string;
  amount: Prisma.Decimal;
}
