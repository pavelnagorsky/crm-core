import { Injectable } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderReturnStatus,
  OrderStatus,
  Prisma,
  ProductUnit,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { activeLocationSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientBookingStatsService } from '../../../bookings/aggregates/services/client-booking-stats.service.js';
import { ClientOrderRow } from '../interfaces/client-order-row.interface.js';
import { ClientProductTopRow } from '../interfaces/client-product-top-row.interface.js';
import { ClientSpendTotal } from '../interfaces/client-spend-total.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import {
  buildClientSpendDocuments,
  clientSpendTotals,
} from '../rules/client-spend.rules.js';

/**
 * Orders of one client across all active locations, for the client card: the product part of
 * the orders of completed visits, and sales. A sale is an active order of the client with a
 * confirmed product line that does not belong to a completed, live visit, so a product is
 * counted exactly once: with its visit, or as a sale.
 */
@Injectable()
export class ClientOrderStatsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: ClientBookingStatsService,
    private readonly locations: LocationService,
  ) {}

  /** Orders of the completed visits of the client, with or without products. */
  visitOrders(
    clientId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<ClientOrderRow[]> {
    return this.orderRows(this.visitOrderWhere(clientId), tx);
  }

  /** Sales of the client, oldest first. */
  sales(
    clientId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<ClientOrderRow[]> {
    return this.orderRows(this.saleWhere(clientId), tx);
  }

  /** Current client of an order; null when the order was deleted. */
  async clientOf(
    orderId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<string | null> {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { clientId: true },
    });
    return order?.clientId ?? null;
  }

  /** Full spend totals per currency for the client activity projection. */
  async spendByCurrency(
    clientId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<ClientSpendTotal[]> {
    const [visits, visitOrders, sales] = await Promise.all([
      this.bookings.completedVisits(clientId, tx),
      this.visitOrders(clientId, tx),
      this.sales(clientId, tx),
    ]);
    const locationIds = [
      ...new Set([
        ...visits.map((visit) => visit.locationId),
        ...visitOrders.map((order) => order.locationId),
        ...sales.map((order) => order.locationId),
      ]),
    ];
    const currencyByLocation = await this.locations.currenciesFor(locationIds, tx);
    const documents = buildClientSpendDocuments(
      visits,
      visitOrders,
      sales,
      currencyByLocation,
    );
    return clientSpendTotals(documents);
  }

  /** Locations with a sale of the client. */
  async soldLocationIds(clientId: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<Array<{ locationId: string }>>(
      Prisma.sql`
        SELECT DISTINCT o."locationId" AS "locationId"
        FROM "Order" o
        WHERE ${this.saleWhere(clientId)}
      `,
    );
    return rows.map((row) => row.locationId);
  }

  /**
   * Products the client bought, from visits and sales together, per product and location:
   * quantity and money net of posted returns. Fully returned products are left out.
   */
  async topProducts(clientId: string): Promise<ClientProductTopRow[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        id: string | null;
        title: string;
        unit: ProductUnit | null;
        locationId: string;
        quantity: string;
        amount: string;
        lastAt: Date;
      }>
    >(Prisma.sql`
      WITH scope AS (
        SELECT o."id", o."locationId", o."occurredAt"
        FROM "Order" o
        WHERE ${this.visitOrderWhere(clientId)}
        UNION ALL
        SELECT o."id", o."locationId", o."occurredAt"
        FROM "Order" o
        WHERE ${this.saleWhere(clientId)}
      )
      SELECT i."catalogItemId" AS "id",
             scope."locationId" AS "locationId",
             (ARRAY_AGG(i."title" ORDER BY scope."occurredAt" DESC))[1] AS "title",
             MAX(i."unit"::text) AS "unit",
             SUM(i."quantity" - COALESCE(returned."quantity", 0))::text AS "quantity",
             SUM(i."lineTotal" - COALESCE(returned."amount", 0))::text AS "amount",
             MAX(scope."occurredAt") AS "lastAt"
      FROM scope
      JOIN "OrderItem" i
        ON i."orderId" = scope."id"
       AND i."type"::text = ${OrderItemType.PRODUCT}
       AND i."status"::text = ${OrderItemStatus.CONFIRMED}
      LEFT JOIN LATERAL (
        SELECT SUM(r."quantity") AS "quantity", SUM(r."lineTotal") AS "amount"
        FROM "OrderReturnItem" r
        JOIN "OrderReturn" product_return ON product_return."id" = r."returnId"
        WHERE r."orderItemId" = i."id"
          AND product_return."status"::text = ${OrderReturnStatus.POSTED}
      ) returned ON TRUE
      GROUP BY i."catalogItemId", scope."locationId"
      HAVING SUM(i."quantity" - COALESCE(returned."quantity", 0)) > 0
    `);
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      unit: row.unit,
      locationId: row.locationId,
      quantity: MoneyUtils.decimal(row.quantity),
      amount: MoneyUtils.decimal(row.amount),
      lastAt: new Date(row.lastAt),
    }));
  }

  /**
   * One row per order of `where` (alias `o`). The sold lines and their returns are summed in
   * separate subqueries: one join of both would repeat each line per return.
   */
  private async orderRows(
    where: Prisma.Sql,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<ClientOrderRow[]> {
    const rows = await tx.$queryRaw<
      Array<{
        orderId: string;
        bookingId: string | null;
        locationId: string;
        occurredAt: Date;
        gross: string;
        discount: string;
        returns: string;
        returnedLines: number;
      }>
    >(Prisma.sql`
      SELECT o."id" AS "orderId",
             o."bookingId" AS "bookingId",
             o."locationId" AS "locationId",
             o."occurredAt" AS "occurredAt",
             sold."gross"::text AS "gross",
             sold."discount"::text AS "discount",
             returned."amount"::text AS "returns",
             returned."lines"::int AS "returnedLines"
      FROM "Order" o
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(i."lineTotal"), 0) AS "gross",
               COALESCE(SUM(CASE WHEN i."customUnitPrice" IS NULL THEN i."discountTotal" ELSE 0 END), 0) AS "discount"
        FROM "OrderItem" i
        WHERE i."orderId" = o."id"
          AND i."type"::text = ${OrderItemType.PRODUCT}
          AND i."status"::text = ${OrderItemStatus.CONFIRMED}
      ) sold ON TRUE
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(r."lineTotal"), 0) AS "amount",
               COUNT(DISTINCT r."orderItemId") AS "lines"
        FROM "OrderReturnItem" r
        JOIN "OrderReturn" product_return ON product_return."id" = r."returnId"
        JOIN "OrderItem" i ON i."id" = r."orderItemId"
        WHERE i."orderId" = o."id"
          AND i."type"::text = ${OrderItemType.PRODUCT}
          AND i."status"::text = ${OrderItemStatus.CONFIRMED}
          AND product_return."status"::text = ${OrderReturnStatus.POSTED}
      ) returned ON TRUE
      WHERE ${where}
      ORDER BY o."occurredAt" ASC, o."id" ASC
    `);
    return rows.map((row) => {
      const gross = MoneyUtils.decimal(row.gross);
      const returns = MoneyUtils.decimal(row.returns);
      return {
        orderId: row.orderId,
        bookingId: row.bookingId,
        locationId: row.locationId,
        occurredAt: new Date(row.occurredAt),
        products: gross.minus(returns),
        discount: MoneyUtils.decimal(row.discount),
        returns,
        returnedLines: row.returnedLines,
      };
    });
  }

  /** Order `o` is the order of a completed visit of the client. */
  private visitOrderWhere(clientId: string): Prisma.Sql {
    return Prisma.sql`
      o."bookingId" IN (${this.bookings.clientVisitIdsSql(clientId)})
      AND ${activeLocationSql(Prisma.sql`o."locationId"`)}
    `;
  }

  /** Order `o` is a sale of the client. */
  private saleWhere(clientId: string): Prisma.Sql {
    return Prisma.sql`
      o."clientId" = ${clientId}
      AND o."status"::text = ${OrderStatus.ACTIVE}
      AND ${activeLocationSql(Prisma.sql`o."locationId"`)}
      AND EXISTS (
        SELECT 1 FROM "OrderItem" product_line
        WHERE product_line."orderId" = o."id"
          AND product_line."type"::text = ${OrderItemType.PRODUCT}
          AND product_line."status"::text = ${OrderItemStatus.CONFIRMED}
      )
      AND NOT ${this.bookings.completedVisitExistsSql(Prisma.sql`o."bookingId"`)}
    `;
  }
}
