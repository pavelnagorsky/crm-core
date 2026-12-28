/**
 * Report of the kept balances against their journals (docs/ledger-read-models-plan.md):
 *
 *   DATABASE_URL=<url> yarn ledger:convergence [limit]
 *
 * Checks the stock on hand and stock value, the balance of every certificate and abonement, the
 * visits of every abonement counter and the money left on every abonement. Nothing is written.
 * 0 differences means every kept value equals its journal; each difference is listed with the
 * row id, the kept value and the journal value. DATABASE_URL is read from the environment only.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { stockLedgerChecks } from '../src/modules/inventory/queries/stock-ledger-checks.js';
import { loyaltyLedgerChecks } from '../src/modules/loyalty/queries/loyalty-ledger-checks.js';
import { LedgerDifferenceRow } from '../src/shared/integrity/interfaces/ledger-difference-row.interface.js';

const CHECKS = [...stockLedgerChecks(), ...loyaltyLedgerChecks()];

async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  const limit = Number(process.argv[2] ?? 50);
  if (!url) {
    console.log('Usage: DATABASE_URL=<url> yarn ledger:convergence [limit]');
    process.exitCode = 1;
    return;
  }
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  try {
    let total = 0;
    for (const check of CHECKS) {
      const rows = await db.$queryRaw<LedgerDifferenceRow[]>(check.sql);
      total += rows.length;
      console.log(`${check.name}: ${rows.length}`);
      for (const row of rows.slice(0, limit))
        console.log(`  ${row.id} kept ${row.kept} journal ${row.journal}`);
    }
    console.log(`Differences: ${total}`);
    if (total) process.exitCode = 2;
  } finally {
    await db.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.log(error);
  process.exitCode = 1;
});
