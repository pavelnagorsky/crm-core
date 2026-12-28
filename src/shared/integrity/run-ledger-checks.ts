import { Prisma } from '@prisma/client';
import { LedgerCheck } from './interfaces/ledger-check.interface.js';
import { LedgerDifferenceRow } from './interfaces/ledger-difference-row.interface.js';
import { LedgerDifference } from './interfaces/ledger-difference.interface.js';

export async function runLedgerChecks(
  db: Pick<Prisma.TransactionClient, '$queryRaw'>,
  checks: readonly LedgerCheck[],
): Promise<LedgerDifference[]> {
  const found: LedgerDifference[] = [];
  for (const { name, sql } of checks)
    for (const row of await db.$queryRaw<LedgerDifferenceRow[]>(sql))
      found.push({ check: name, ...row });
  return found;
}
