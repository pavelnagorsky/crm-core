import { InventoryMovementType, Prisma } from '@prisma/client';
import { ProductPurpose } from '../../products/enums/product-purpose.enum.js';

/** The window of "sold in the last N days" and of the forecast of the stock. */
export const INVENTORY_USAGE_DAYS = 30;
/** No sales and no write-offs for this long: the stock does not move. */
export const INVENTORY_DEAD_STOCK_DAYS = 90;

const MS_IN_DAY = 24 * 60 * 60 * 1000;

/** The start of a window of `days` days that ends now. */
export function inventoryUsageSince(days: number, now = new Date()): Date {
  return new Date(now.getTime() - days * MS_IN_DAY);
}

const movementType = (type: InventoryMovementType): Prisma.Sql =>
  Prisma.sql`CAST(${type} AS "InventoryMovementType")`;

/** Sold quantity of the group (sales minus returns, never below 0). `im` is the movement. */
export function inventorySoldSql(filter: Prisma.Sql = Prisma.sql`TRUE`): Prisma.Sql {
  return Prisma.sql`GREATEST(COALESCE(-SUM(im."quantityDelta") FILTER (WHERE ${filter}
    AND im."type" IN (${movementType(InventoryMovementType.SALE)}, ${movementType(InventoryMovementType.SALE_REVERSAL)})), 0), 0)`;
}

/** Written off quantity of the group, positive. A write-off that was reversed does not count. */
export function inventoryWrittenOffSql(filter: Prisma.Sql = Prisma.sql`TRUE`): Prisma.Sql {
  return Prisma.sql`COALESCE(-SUM(im."quantityDelta") FILTER (WHERE ${filter}
    AND im."type" = ${movementType(InventoryMovementType.WRITE_OFF)}
    AND NOT EXISTS (SELECT 1 FROM "InventoryMovement" reversal WHERE reversal."reversedMovementId" = im."id")), 0)`;
}

/**
 * A movement that tells the stock is in use: a sale of a product for sale or a write-off of an
 * internal one. A purpose filter narrows the use to that purpose. `im` is the movement; the
 * purpose flags are the columns `isForSale` and `isForInternalUse` of the product (`product`).
 */
export function inventoryUsedSql(
  purpose: ProductPurpose | undefined,
  product: Prisma.Sql,
): Prisma.Sql {
  return Prisma.sql`(
    (${purpose !== ProductPurpose.INTERNAL} AND ${product}."isForSale" AND im."type" = ${movementType(InventoryMovementType.SALE)})
    OR (${purpose !== ProductPurpose.SALE} AND ${product}."isForInternalUse" AND im."type" = ${movementType(InventoryMovementType.WRITE_OFF)})
  )`;
}
