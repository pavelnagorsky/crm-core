import { Prisma } from '@prisma/client';

/** Finds kept balances that differ from their journal; the rows are `LedgerDifferenceRow`. */
export interface LedgerCheck {
  name: string;
  sql: Prisma.Sql;
}
