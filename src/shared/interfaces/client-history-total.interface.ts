import { Prisma } from '@prisma/client';

/** Count and amount of the rows of a history list in one currency. */
export interface ClientHistoryTotal {
  currency: string;
  count: number;
  amount: Prisma.Decimal;
}
