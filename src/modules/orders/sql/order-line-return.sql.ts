import { Prisma } from '@prisma/client';

/** Money of one order line that went back through posted returns. */
export function orderLineReturnedSql(orderItemId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`COALESCE((
    SELECT SUM(ri."lineTotal")
    FROM "OrderReturnItem" ri
    JOIN "OrderReturn" rt ON rt."id" = ri."returnId" AND rt."status"::text = 'POSTED'
    WHERE ri."orderItemId" = ${orderItemId}
  ), 0)`;
}

/** Quantity of one order line that went back through posted returns. */
export function orderLineReturnedQuantitySql(
  orderItemId: Prisma.Sql,
): Prisma.Sql {
  return Prisma.sql`COALESCE((
    SELECT SUM(ri."quantity")
    FROM "OrderReturnItem" ri
    JOIN "OrderReturn" rt ON rt."id" = ri."returnId" AND rt."status"::text = 'POSTED'
    WHERE ri."orderItemId" = ${orderItemId}
  ), 0)`;
}

/**
 * Sold products of the visit order of a booking: confirmed product lines minus posted
 * returns, 0 without any. The same rule as `orderProductsNet`.
 */
export function visitProductsNetSql(bookingId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`COALESCE((
    SELECT SUM(oi."lineTotal" - ${orderLineReturnedSql(Prisma.sql`oi."id"`)})
    FROM "Order" vo
    JOIN "OrderItem" oi ON oi."orderId" = vo."id"
    WHERE vo."bookingId" = ${bookingId}
      AND vo."status"::text = 'ACTIVE'
      AND oi."type"::text = 'PRODUCT'
      AND oi."status"::text = 'CONFIRMED'
  ), 0)`;
}

/** The booking with this id is a completed visit that is not deleted. */
export function completedVisitSql(bookingId: Prisma.Sql): Prisma.Sql {
  return Prisma.sql`EXISTS (
    SELECT 1 FROM "Booking" vb
    WHERE vb."id" = ${bookingId}
      AND vb."status"::text = 'COMPLETED'
      AND vb."deletedAt" IS NULL
  )`;
}
