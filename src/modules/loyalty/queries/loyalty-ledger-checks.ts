import { Prisma } from '@prisma/client';
import { LedgerCheck } from '../../../shared/integrity/interfaces/ledger-check.interface.js';

/** Kept balances of certificates, abonements and bonuses against the journal: of one brand, or of all. */
export function loyaltyLedgerChecks(brandId?: string): LedgerCheck[] {
  const scope = brandId
    ? Prisma.sql`a."brandId" = ${brandId}`
    : Prisma.sql`true`;
  return [
    {
      name: 'Account balance (LoyaltyAccount.balance = SUM(amount))',
      sql: Prisma.sql`
        SELECT a."id", a."balance"::text AS kept,
               COALESCE(SUM(e."amount"), 0)::text AS journal
        FROM "LoyaltyAccount" a
        LEFT JOIN "LoyaltyEntry" e ON e."accountId" = a."id"
        WHERE ${scope}
        GROUP BY a."id", a."balance"
        HAVING a."balance" <> COALESCE(SUM(e."amount"), 0)`,
    },
    {
      name: 'Abonement counter visits (balance = initialVisits + SUM(amount))',
      sql: Prisma.sql`
        SELECT c."id", c."balance"::text AS kept,
               (c."initialVisits" + COALESCE(SUM(e."amount"), 0))::text AS journal
        FROM "AbonementCounter" c
        JOIN "LoyaltyAccount" a ON a."id" = c."accountId"
        LEFT JOIN "LoyaltyEntry" e ON e."counterId" = c."id"
        WHERE ${scope}
        GROUP BY c."id", c."balance", c."initialVisits"
        HAVING c."balance" <> c."initialVisits" + COALESCE(SUM(e."amount"), 0)`,
    },
    {
      name: 'Abonement money left (AbonementDetails.valueLeft = SUM(value))',
      sql: Prisma.sql`
        SELECT d."accountId" AS id, d."valueLeft"::text AS kept,
               COALESCE(SUM(e."value"), 0)::text AS journal
        FROM "AbonementDetails" d
        JOIN "LoyaltyAccount" a ON a."id" = d."accountId"
        LEFT JOIN "LoyaltyEntry" e ON e."accountId" = d."accountId"
        WHERE ${scope}
        GROUP BY d."accountId", d."valueLeft"
        HAVING d."valueLeft" <> COALESCE(SUM(e."value"), 0)`,
    },
  ];
}
