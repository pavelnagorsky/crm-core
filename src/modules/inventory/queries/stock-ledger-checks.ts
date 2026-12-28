import { Prisma } from '@prisma/client';
import { LedgerCheck } from '../../../shared/integrity/interfaces/ledger-check.interface.js';

/** Kept stock against the movements: of one brand, or of all without `brandId`. */
export function stockLedgerChecks(brandId?: string): LedgerCheck[] {
  const scope = brandId
    ? Prisma.sql`b."productLocationId" IN (
        SELECT pl."id" FROM "ProductLocation" pl JOIN "Location" l ON l."id" = pl."locationId"
        WHERE l."brandId" = ${brandId})`
    : Prisma.sql`true`;
  return [
    {
      name: 'Stock on hand (InventoryBalance.quantityOnHand = SUM(quantityDelta))',
      sql: Prisma.sql`
        SELECT b."productLocationId" AS id, b."quantityOnHand"::text AS kept,
               COALESCE(SUM(m."quantityDelta"), 0)::text AS journal
        FROM "InventoryBalance" b
        LEFT JOIN "InventoryMovement" m ON m."productLocationId" = b."productLocationId"
        WHERE ${scope}
        GROUP BY b."productLocationId", b."quantityOnHand"
        HAVING b."quantityOnHand" <> COALESCE(SUM(m."quantityDelta"), 0)`,
    },
    {
      name: 'Stock value (InventoryBalance.stockValue = stockValueAfter of the last movement)',
      sql: Prisma.sql`
        SELECT b."productLocationId" AS id, b."stockValue"::text AS kept,
               COALESCE(last."stockValueAfter", 0)::text AS journal
        FROM "InventoryBalance" b
        LEFT JOIN LATERAL (
          SELECT m."stockValueAfter" FROM "InventoryMovement" m
          WHERE m."productLocationId" = b."productLocationId"
          ORDER BY m."sequence" DESC LIMIT 1
        ) last ON true
        WHERE ${scope} AND b."stockValue" <> COALESCE(last."stockValueAfter", 0)`,
    },
  ];
}
