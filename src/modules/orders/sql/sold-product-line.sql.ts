import { Prisma } from '@prisma/client';
import {
  orderLineReturnedQuantitySql,
  orderLineReturnedSql,
} from './order-line-return.sql.js';

/**
 * «Продано» of product analytics, one rule for every report (docs/orders.md, «Продано»):
 * a CONFIRMED product line of an ACTIVE order minus its posted returns, by the date of the
 * line. A return takes its amount, quantity and cost off the line it came from, whatever day
 * it was. A line returned in full is not a sale. Products of a deleted visit are not counted,
 * as in the price analytics and the promotion stats.
 */

/** Line total of the order item `alias` minus its posted returns. */
export function soldLineTotalSql(alias: string): Prisma.Sql {
  const line = Prisma.raw(`${alias}."id"`);
  return Prisma.sql`(${Prisma.raw(`${alias}."lineTotal"`)} - ${orderLineReturnedSql(line)})`;
}

/** Cost of the order item `alias` minus the cost of its posted returns. */
export function soldLineCostSql(alias: string): Prisma.Sql {
  const line = Prisma.raw(`${alias}."id"`);
  return Prisma.sql`(COALESCE(${Prisma.raw(`${alias}."lineCostSnapshot"`)}, 0) - COALESCE((
    SELECT SUM(COALESCE(ri."lineCostSnapshot", 0))
    FROM "OrderReturnItem" ri
    JOIN "OrderReturn" rt ON rt."id" = ri."returnId" AND rt."status"::text = 'POSTED'
    WHERE ri."orderItemId" = ${line}
  ), 0))`;
}

/** The order item `alias` is a product line still sold: confirmed and not returned in full. */
export function soldProductLineSql(alias: string): Prisma.Sql {
  const line = Prisma.raw(`${alias}."id"`);
  return Prisma.sql`${Prisma.raw(`${alias}."type"`)}::text = 'PRODUCT'
    AND ${Prisma.raw(`${alias}."status"`)}::text = 'CONFIRMED'
    AND ${Prisma.raw(`${alias}."quantity"`)} > ${orderLineReturnedQuantitySql(line)}`;
}

/** The order `alias` is active and not the order of a deleted visit. */
export function soldOrderSql(alias: string): Prisma.Sql {
  const order = Prisma.raw(alias);
  return Prisma.sql`${order}."status"::text = 'ACTIVE'
    AND (${order}."bookingId" IS NULL OR NOT EXISTS (
      SELECT 1 FROM "Booking" deleted_visit
      WHERE deleted_visit."id" = ${order}."bookingId"
        AND deleted_visit."deletedAt" IS NOT NULL
    ))`;
}
