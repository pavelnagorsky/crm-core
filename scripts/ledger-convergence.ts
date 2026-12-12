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

interface Difference {
  id: string;
  kept: string;
  journal: string;
}

const CHECKS: { name: string; sql: string }[] = [
  {
    name: 'Stock on hand (InventoryBalance.quantityOnHand = SUM(quantityDelta))',
    sql: `
      SELECT b."productLocationId" AS id, b."quantityOnHand"::text AS kept,
             COALESCE(SUM(m."quantityDelta"), 0)::text AS journal
      FROM "InventoryBalance" b
      LEFT JOIN "InventoryMovement" m ON m."productLocationId" = b."productLocationId"
      GROUP BY b."productLocationId", b."quantityOnHand"
      HAVING b."quantityOnHand" <> COALESCE(SUM(m."quantityDelta"), 0)`,
  },
  {
    name: 'Stock value (InventoryBalance.stockValue = stockValueAfter of the last movement)',
    sql: `
      SELECT b."productLocationId" AS id, b."stockValue"::text AS kept,
             COALESCE(last."stockValueAfter", 0)::text AS journal
      FROM "InventoryBalance" b
      LEFT JOIN LATERAL (
        SELECT m."stockValueAfter" FROM "InventoryMovement" m
        WHERE m."productLocationId" = b."productLocationId"
        ORDER BY m."sequence" DESC LIMIT 1
      ) last ON true
      WHERE b."stockValue" <> COALESCE(last."stockValueAfter", 0)`,
  },
  {
    name: 'Account balance (LoyaltyAccount.balance = SUM(amount))',
    sql: `
      SELECT a."id", a."balance"::text AS kept,
             COALESCE(SUM(e."amount"), 0)::text AS journal
      FROM "LoyaltyAccount" a
      LEFT JOIN "LoyaltyEntry" e ON e."accountId" = a."id"
      GROUP BY a."id", a."balance"
      HAVING a."balance" <> COALESCE(SUM(e."amount"), 0)`,
  },
  {
    name: 'Abonement counter visits (balance = initialVisits + SUM(amount))',
    sql: `
      SELECT c."id", c."balance"::text AS kept,
             (c."initialVisits" + COALESCE(SUM(e."amount"), 0))::text AS journal
      FROM "AbonementCounter" c
      LEFT JOIN "LoyaltyEntry" e ON e."counterId" = c."id"
      GROUP BY c."id", c."balance", c."initialVisits"
      HAVING c."balance" <> c."initialVisits" + COALESCE(SUM(e."amount"), 0)`,
  },
  {
    name: 'Abonement money left (AbonementDetails.valueLeft = SUM(value))',
    sql: `
      SELECT d."accountId" AS id, d."valueLeft"::text AS kept,
             COALESCE(SUM(e."value"), 0)::text AS journal
      FROM "AbonementDetails" d
      LEFT JOIN "LoyaltyEntry" e ON e."accountId" = d."accountId"
      GROUP BY d."accountId", d."valueLeft"
      HAVING d."valueLeft" <> COALESCE(SUM(e."value"), 0)`,
  },
];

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
      const rows = await db.$queryRawUnsafe<Difference[]>(check.sql);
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
