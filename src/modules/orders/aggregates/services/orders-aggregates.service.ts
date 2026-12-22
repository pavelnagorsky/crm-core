import { Injectable } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  Prisma,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { activeLocationSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { BookingsAggregatesService } from '../../../bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientRevenueAggregatesService } from '../../../bookings/aggregates/services/client-revenue-aggregates.service.js';
import { PaymentsAggregatesService } from '../../../payments/aggregates/services/payments-aggregates.service.js';
import { AggregateRange } from '../../../bookings/interfaces/aggregate-range.interface.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { ClientSalesRange } from '../interfaces/client-sales-range.interface.js';
import { FinanceRange } from '../interfaces/finance-range.interface.js';
import { NotSpecifiedResult } from '../interfaces/not-specified-result.interface.js';
import { NotSpecifiedSqlRow } from '../interfaces/not-specified-sql-row.interface.js';
import { ClientSalesSeriesRange } from '../interfaces/client-sales-series-range.interface.js';
import { OrderClientRevenueBucket } from '../interfaces/order-client-revenue-bucket.interface.js';
import { OrderClientRevenueTotals } from '../interfaces/order-client-revenue-totals.interface.js';
import { ProductSalesKpiSeriesRow } from '../interfaces/product-sales-kpi-series-row.interface.js';
import { ProductSalesKpiSnapshot } from '../interfaces/product-sales-kpi-snapshot.interface.js';
import { ProductSalesRange } from '../interfaces/product-sales-range.interface.js';
import { ProductSalesSeriesRange } from '../interfaces/product-sales-series-range.interface.js';
import { ProductSalesSeriesRow } from '../interfaces/product-sales-series-row.interface.js';
import { ProductSalesSnapshot } from '../interfaces/product-sales-snapshot.interface.js';
import { ProductSalesClientRow } from '../interfaces/product-sales-client-row.interface.js';
import { ProductSalesProductRow } from '../interfaces/product-sales-product-row.interface.js';
import { ProductStockRow } from '../interfaces/product-stock-row.interface.js';
import { ProductSalesStaffRow } from '../interfaces/product-sales-staff-row.interface.js';
import { SoldItemRange } from '../interfaces/sold-item-range.interface.js';
import { orderLineReturnedQuantitySql } from '../../sql/order-line-return.sql.js';
import { notSpecifiedResult } from '../rules/not-specified.rules.js';
import {
  soldLineCostSql,
  soldLineTotalSql,
  soldOrderSql,
  soldProductLineSql,
} from '../../sql/sold-product-line.sql.js';


@Injectable()
export class OrdersAggregatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookingsAggregates: BookingsAggregatesService,
    private readonly bookingClientRevenue: ClientRevenueAggregatesService,
    private readonly paymentsAggregates: PaymentsAggregatesService,
  ) {}

  /**
   * Visits and sales of the range with something due and no active payment record:
   * closed visits by their start (services as by the booking plus sold products) and active
   * sales by their date, with the count of draft product lines of their order. `items` are the
   * first `limit` by time; `count` and `amount` cover all.
   */
  async notSpecified(
    range: FinanceRange,
    limit: number,
    client: Prisma.TransactionClient = this.db,
  ): Promise<NotSpecifiedResult> {
    const rows = await client.$queryRaw<NotSpecifiedSqlRow[]>(Prisma.sql`
      WITH due_rows AS (${this.dueRowsSql(range)})
      SELECT kind,
             "orderId",
             "bookingId",
             "bookingStatus",
             at_utc AT TIME ZONE 'UTC' AS at,
             NULLIF("clientName", '') AS "clientName",
             "staffNames",
             "amountDue"::text AS "amountDue",
             "draftProductsCount",
             COUNT(*) OVER () AS "totalCount",
             (SUM("amountDue") OVER ())::text AS "totalAmount"
      FROM due_rows
      WHERE "amountDue" > 0
      ORDER BY at_utc ASC, COALESCE("bookingId", "orderId") ASC
      LIMIT ${limit}
    `);
    return notSpecifiedResult(rows, limit);
  }

  /**
   * Ids of the orders of the range that are due and have no active payment record: the same
   * rows as `notSpecified`, all of them. Visits without an order have no id and are left out.
   */
  async notSpecifiedOrderIds(
    range: FinanceRange,
    client: Prisma.TransactionClient = this.db,
  ): Promise<string[]> {
    const rows = await client.$queryRaw<{ orderId: string }[]>(Prisma.sql`
      WITH due_rows AS (${this.dueRowsSql(range)})
      SELECT DISTINCT "orderId"
      FROM due_rows
      WHERE "amountDue" > 0 AND "orderId" IS NOT NULL
    `);
    return rows.map((row) => row.orderId);
  }

  /** Visit and sale rows with something due and no active payment record. */
  private dueRowsSql(range: FinanceRange): Prisma.Sql {
    const noRecords = this.paymentsAggregates.noActiveRecordsSql(
      Prisma.sql`o."id"`,
    );
    return Prisma.sql`
      ${this.visitDueRowsSql(range, noRecords)}
      UNION ALL
      ${this.saleDueRowsSql(range, noRecords)}
    `;
  }

  /**
   * "Not specified" rows of closed visits by their start: services as by the booking plus
   * sold products. A visit without an order has nothing recorded.
   */
  private visitDueRowsSql(
    range: FinanceRange,
    noRecords: Prisma.Sql,
  ): Prisma.Sql {
    return Prisma.sql`
      SELECT 'VISIT' AS kind,
             o."id" AS "orderId",
             v."bookingId" AS "bookingId",
             v."status" AS "bookingStatus",
             v."startAt" AS at_utc,
             v."clientName" AS "clientName",
             v."staffNames" AS "staffNames",
             v."servicesDue" + COALESCE(products.net, 0) AS "amountDue",
             COALESCE(drafts.n, 0) AS "draftProductsCount"
      FROM (${this.bookingsAggregates.closedVisitsSql(range)}) v
      LEFT JOIN "Order" o
        ON o."bookingId" = v."bookingId" AND o."locationId" = ${range.locationId}
      LEFT JOIN LATERAL (${this.productsNetSql()}) products ON TRUE
      LEFT JOIN LATERAL (${this.draftProductsSql()}) drafts ON TRUE
      WHERE o."id" IS NULL OR ${noRecords}
    `;
  }

  /** "Not specified" rows of active sales by their date: sold products, sellers as staff. */
  private saleDueRowsSql(
    range: FinanceRange,
    noRecords: Prisma.Sql,
  ): Prisma.Sql {
    return Prisma.sql`
      SELECT 'SALE' AS kind,
             o."id" AS "orderId",
             NULL AS "bookingId",
             NULL AS "bookingStatus",
             o."occurredAt" AS at_utc,
             o."clientName" AS "clientName",
             ARRAY(
               SELECT DISTINCT seller."sellerName"
               FROM "OrderItem" seller
               WHERE seller."orderId" = o."id"
                 AND seller."type"::text = ${OrderItemType.PRODUCT}
                 AND seller."status"::text = ${OrderItemStatus.CONFIRMED}
                 AND seller."sellerName" IS NOT NULL
               ORDER BY seller."sellerName"
             ) AS "staffNames",
             COALESCE(products.net, 0) AS "amountDue",
             COALESCE(drafts.n, 0) AS "draftProductsCount"
      FROM "Order" o
      LEFT JOIN LATERAL (${this.productsNetSql()}) products ON TRUE
      LEFT JOIN LATERAL (${this.draftProductsSql()}) drafts ON TRUE
      WHERE o."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`o."locationId"`)}
        AND o."bookingId" IS NULL
        AND o."status"::text = ${OrderStatus.ACTIVE}
        AND o."occurredAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
        AND o."occurredAt" < ${range.to}::timestamptz AT TIME ZONE 'UTC'
        AND ${noRecords}
    `;
  }

  /** Draft product lines of order `o` (none without an order). Column `n`. */
  private draftProductsSql(): Prisma.Sql {
    return Prisma.sql`
      SELECT COUNT(*)::int AS n
      FROM "OrderItem" d
      WHERE d."orderId" = o."id"
        AND d."type"::text = ${OrderItemType.PRODUCT}
        AND d."status"::text = ${OrderItemStatus.DRAFT}
    `;
  }

  /** Sold products of order `o`: confirmed product lines minus their posted returns. Column `net`. */
  private productsNetSql(): Prisma.Sql {
    return Prisma.sql`
      SELECT COALESCE(SUM(${soldLineTotalSql('sold')}), 0) AS net
      FROM "OrderItem" sold
      WHERE sold."orderId" = o."id"
        AND sold."type"::text = ${OrderItemType.PRODUCT}
        AND sold."status"::text = ${OrderItemStatus.CONFIRMED}
    `;
  }

  async productSalesSnapshot(
    range: ProductSalesRange,
  ): Promise<ProductSalesSnapshot> {
    if (range.locationIds.length === 0)
      return {
        revenue: MoneyUtils.decimal(0),
        standaloneOrderCount: 0,
        extraLinkedBookingCount: 0,
      };
    const completedBookingExists =
      this.bookingsAggregates.completedBookingExists(
        this.bookingRange(range),
        Prisma.sql`o."bookingId"`,
      );
    const rows = await this.db.$queryRaw<
      Array<{
        revenue: string;
        standaloneOrderCount: bigint;
        extraLinkedBookingCount: bigint;
      }>
    >(
      Prisma.sql`
        WITH sold_orders AS (
          SELECT i."orderId", SUM(${soldLineTotalSql('i')}) AS revenue
          FROM "OrderItem" i
          JOIN "Order" o ON o."id" = i."orderId"
          WHERE ${this.soldItemScope(range, 'i')}
            AND ${soldOrderSql('o')}
          GROUP BY i."orderId"
        )
        SELECT
          COALESCE(SUM(sold_orders.revenue), 0)::text AS revenue,
          COUNT(*) FILTER (WHERE o."bookingId" IS NULL)::bigint AS "standaloneOrderCount",
          COUNT(DISTINCT o."bookingId") FILTER (
            WHERE o."bookingId" IS NOT NULL
              AND NOT (${completedBookingExists})
          )::bigint AS "extraLinkedBookingCount"
        FROM sold_orders
        JOIN "Order" o ON o."id" = sold_orders."orderId"
      `,
    );
    const row = rows[0];
    return {
      revenue: MoneyUtils.decimal(row?.revenue),
      standaloneOrderCount: Number(row?.standaloneOrderCount ?? 0),
      extraLinkedBookingCount: Number(row?.extraLinkedBookingCount ?? 0),
    };
  }

  async productRevenue(range: ProductSalesRange): Promise<Prisma.Decimal> {
    if (range.locationIds.length === 0) return MoneyUtils.decimal(0);
    const rows = await this.db.$queryRaw<Array<{ revenue: string }>>(
      Prisma.sql`
        SELECT COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue
        ${this.soldItemsFrom(range)}
      `,
    );
    return MoneyUtils.decimal(rows[0]?.revenue);
  }

  async productSalesKpiSnapshot(
    range: ProductSalesRange,
  ): Promise<ProductSalesKpiSnapshot> {
    if (range.locationIds.length === 0) return emptyProductSalesKpiSnapshot();
    const rows = await this.db.$queryRaw<
      Array<{
        revenue: string;
        grossProfit: string;
        buyerCount: bigint;
        repeatBuyerCount: bigint;
      }>
    >(
      Prisma.sql`
        SELECT
          COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue,
          COALESCE(SUM(${soldLineTotalSql('i')} - ${soldLineCostSql('i')}), 0)::text
            AS "grossProfit",
          COUNT(DISTINCT o."clientId") FILTER (
            WHERE o."clientId" IS NOT NULL
          )::bigint AS "buyerCount",
          COUNT(DISTINCT o."clientId") FILTER (
            WHERE o."clientId" IS NOT NULL
              AND ${this.priorProductSaleExists(range)}
          )::bigint AS "repeatBuyerCount"
        ${this.soldItemsFrom(range)}
      `,
    );
    return mapProductSalesKpiSnapshot(rows[0]);
  }

  async productSalesSeries(
    range: ProductSalesSeriesRange,
  ): Promise<ProductSalesSeriesRow[]> {
    if (range.locationIds.length === 0) return [];
    const bucket = this.bucketExpr(
      range.granularity,
      range.timezone,
      'i."occurredAt"',
    );
    const rows = await this.db.$queryRaw<
      Array<{ bucket: Date; revenue: string }>
    >(
      Prisma.sql`
        SELECT ${bucket} AS bucket,
               COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue
        ${this.soldItemsFrom(range)}
        GROUP BY bucket
        ORDER BY bucket ASC
      `,
    );
    return rows.map((row) => ({
      bucket: new Date(row.bucket),
      revenue: MoneyUtils.decimal(row.revenue),
    }));
  }

  async productSalesKpiSeries(
    range: ProductSalesSeriesRange,
  ): Promise<ProductSalesKpiSeriesRow[]> {
    if (range.locationIds.length === 0) return [];
    const bucket = this.bucketExpr(
      range.granularity,
      range.timezone,
      'i."occurredAt"',
    );
    const rows = await this.db.$queryRaw<
      Array<{
        bucket: Date;
        revenue: string;
        grossProfit: string;
        buyerCount: bigint;
        repeatBuyerCount: bigint;
      }>
    >(
      Prisma.sql`
        SELECT ${bucket} AS bucket,
               COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue,
               COALESCE(SUM(${soldLineTotalSql('i')} - ${soldLineCostSql('i')}), 0)::text
                 AS "grossProfit",
               COUNT(DISTINCT o."clientId") FILTER (
                 WHERE o."clientId" IS NOT NULL
               )::bigint AS "buyerCount",
               COUNT(DISTINCT o."clientId") FILTER (
                 WHERE o."clientId" IS NOT NULL
                   AND ${this.priorProductSaleExists(range)}
               )::bigint AS "repeatBuyerCount"
        ${this.soldItemsFrom(range)}
        GROUP BY bucket
        ORDER BY bucket ASC
      `,
    );
    return rows.map((row) => ({
      bucket: new Date(row.bucket),
      revenue: MoneyUtils.decimal(row.revenue),
      grossProfit: MoneyUtils.decimal(row.grossProfit),
      buyerCount: Number(row.buyerCount),
      repeatBuyerCount: Number(row.repeatBuyerCount),
    }));
  }

  /** Sold products of the range, net of returns. Lines without a product (catalogItemId) are left out. */
  async productSalesByProduct(
    range: ProductSalesRange,
  ): Promise<ProductSalesProductRow[]> {
    if (range.locationIds.length === 0) return [];
    const rows = await this.db.$queryRaw<
      Array<{
        productId: string;
        title: string;
        quantity: string;
        revenue: string;
        cost: string | null;
      }>
    >(
      Prisma.sql`
        SELECT i."catalogItemId" AS "productId",
               MAX(i."title") AS title,
               SUM(i."quantity" - ${orderLineReturnedQuantitySql(Prisma.sql`i."id"`)})::text AS quantity,
               COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue,
               CASE WHEN bool_and(i."lineCostSnapshot" IS NOT NULL)
                    THEN SUM(${soldLineCostSql('i')})::text END AS cost
        ${this.soldItemsFrom(range)}
          AND i."catalogItemId" IS NOT NULL
        GROUP BY i."catalogItemId"
      `,
    );
    return rows.map((row) => ({
      productId: row.productId,
      title: row.title,
      quantity: MoneyUtils.decimal(row.quantity),
      revenue: MoneyUtils.decimal(row.revenue),
      cost: row.cost === null ? null : MoneyUtils.decimal(row.cost),
    }));
  }

  /** What is on hand now and the reorder level of tracked products at the location. */
  async productStock(
    locationId: string,
    productIds: string[],
  ): Promise<ProductStockRow[]> {
    if (productIds.length === 0) return [];
    const rows = await this.db.$queryRaw<
      Array<{ productId: string; quantity: string; reorderLevel: string }>
    >(
      Prisma.sql`
        SELECT pl."productId" AS "productId",
               COALESCE(ib."quantityOnHand", 0)::text AS quantity,
               pl."reorderLevel"::text AS "reorderLevel"
        FROM "ProductLocation" pl
        LEFT JOIN "InventoryBalance" ib ON ib."productLocationId" = pl."id"
        WHERE pl."locationId" = ${locationId}
          AND pl."trackInventory"
          AND pl."productId" IN (${Prisma.join(productIds)})
      `,
    );
    return rows.map((row) => ({
      productId: row.productId,
      quantity: MoneyUtils.decimal(row.quantity),
      reorderLevel: MoneyUtils.decimal(row.reorderLevel),
    }));
  }

  async productSalesByStaff(
    range: ProductSalesRange,
  ): Promise<ProductSalesStaffRow[]> {
    if (range.locationIds.length === 0) return [];
    const rows = await this.db.$queryRaw<
      Array<{
        staffId: string;
        staffName: string;
        orderCount: bigint;
        revenue: string;
      }>
    >(
      Prisma.sql`
        SELECT i."sellerStaffId" AS "staffId",
               MAX(i."sellerName") AS "staffName",
               COUNT(DISTINCT o."id")::bigint AS "orderCount",
               COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue
        ${this.soldItemsFrom(range)}
          AND i."sellerStaffId" IS NOT NULL
        GROUP BY i."sellerStaffId"
      `,
    );
    return rows.map((row) => ({
      staffId: row.staffId,
      staffName: row.staffName,
      orderCount: Number(row.orderCount),
      revenue: MoneyUtils.decimal(row.revenue),
    }));
  }

  /** Product sales of [from, to) summed per client, for the sales that name a client. */
  async productSalesByClient(
    range: ClientSalesRange,
  ): Promise<ProductSalesClientRow[]> {
    if (range.locationIds.length === 0) return [];
    const rows = await this.db.$queryRaw<
      Array<{ clientId: string; revenue: string }>
    >(
      Prisma.sql`
        SELECT o."clientId" AS "clientId",
               COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue
        ${this.soldItemsFrom(range)}
          AND o."clientId" IS NOT NULL
        GROUP BY o."clientId"
      `,
    );
    return rows.map((row) => ({
      clientId: row.clientId,
      revenue: MoneyUtils.decimal(row.revenue),
    }));
  }

  async clientRevenue(
    range: ClientSalesRange,
  ): Promise<OrderClientRevenueTotals> {
    if (range.locationIds.length === 0) return emptyOrderClientRevenue();
    const bookingClientIds =
      this.bookingClientRevenue.clientRevenueClientIdsSql(range);
    const rows = await this.db.$queryRaw<
      Array<{
        revenue: string;
        activeClients: bigint;
        sharedClients: bigint;
      }>
    >(
      Prisma.sql`
        SELECT COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue,
               COUNT(DISTINCT o."clientId")::bigint AS "activeClients",
               COUNT(DISTINCT o."clientId") FILTER (
                 WHERE o."clientId" IN (${bookingClientIds})
               )::bigint AS "sharedClients"
        ${this.soldItemsFrom(range)}
          AND o."clientId" IS NOT NULL
      `,
    );
    return mapOrderClientRevenue(rows[0]);
  }

  async clientRevenueSeries(
    range: ClientSalesSeriesRange,
  ): Promise<OrderClientRevenueBucket[]> {
    if (range.locationIds.length === 0) return [];
    const bookingClientsByBucket =
      this.bookingClientRevenue.clientRevenueClientsByBucketSql(range);
    const bucket = this.bucketExpr(
      range.granularity,
      range.timezone,
      'i."occurredAt"',
    );
    const rows = await this.db.$queryRaw<
      Array<{
        bucket: Date;
        revenue: string;
        activeClients: bigint;
        sharedClients: bigint;
      }>
    >(
      Prisma.sql`
        WITH booking_clients AS (
          ${bookingClientsByBucket}
        )
        SELECT ${bucket} AS bucket,
               COALESCE(SUM(${soldLineTotalSql('i')}), 0)::text AS revenue,
               COUNT(DISTINCT o."clientId")::bigint AS "activeClients",
               COUNT(DISTINCT o."clientId") FILTER (
                 WHERE EXISTS (
                   SELECT 1
                   FROM booking_clients bc
                   WHERE bc."clientId" = o."clientId"
                     AND bc.bucket = ${bucket}
                 )
               )::bigint AS "sharedClients"
        ${this.soldItemsFrom(range)}
          AND o."clientId" IS NOT NULL
        GROUP BY 1
        ORDER BY 1 ASC
      `,
    );
    return rows.map((row) => ({
      bucket: new Date(row.bucket),
      revenue: MoneyUtils.decimal(row.revenue),
      activeClients: Number(row.activeClients),
      sharedClients: Number(row.sharedClients),
    }));
  }

  private bookingRange(range: ProductSalesRange): AggregateRange {
    return {
      locationIds: range.locationIds,
      from: range.from,
      to: range.to,
      staffId: range.staffId,
      catalogItemId: range.catalogItemId,
      categoryId: range.categoryId,
    };
  }

  /**
   * `FROM` and `WHERE` of the sold product lines `i` of the range with their orders `o`
   * (`sold-product-line.sql.ts`). Callers may append `AND ...` conditions.
   */
  private soldItemsFrom(range: SoldItemRange): Prisma.Sql {
    return Prisma.sql`
      FROM "OrderItem" i
      JOIN "Order" o ON o."id" = i."orderId"
      WHERE ${this.soldItemScope(range, 'i')}
        AND ${soldOrderSql('o')}
    `;
  }

  /**
   * Sold product lines of the range by the line's own location (OrderItem.locationId) and
   * date, with the staff, product and category filters. The order is checked by `soldOrderSql`.
   */
  private soldItemScope(range: SoldItemRange, alias: 'i' | 'pi'): Prisma.Sql {
    const parts = this.soldItemBaseScope(range, alias);
    const occurredAt = Prisma.raw(`${alias}."occurredAt"`);
    parts.push(
      Prisma.sql`${occurredAt} >= ${range.from}::timestamptz AT TIME ZONE 'UTC'`,
    );
    parts.push(
      Prisma.sql`${occurredAt} < ${range.to}::timestamptz AT TIME ZONE 'UTC'`,
    );
    return Prisma.join(parts, ' AND ');
  }

  private soldItemBaseScope(range: SoldItemRange, alias: 'i' | 'pi'): Prisma.Sql[] {
    const location = Prisma.raw(`${alias}."locationId"`);
    const parts: Prisma.Sql[] = [
      range.locationIds.length
        ? Prisma.sql`${location} IN (${Prisma.join(range.locationIds)})`
        : Prisma.sql`FALSE`,
      activeLocationSql(Prisma.sql`${location}`),
      soldProductLineSql(alias),
    ];
    if (range.staffId)
      parts.push(
        Prisma.sql`${Prisma.raw(`${alias}."sellerStaffId"`)} = ${range.staffId}`,
      );
    if (range.catalogItemId)
      parts.push(
        Prisma.sql`${Prisma.raw(`${alias}."catalogItemId"`)} = ${range.catalogItemId}`,
      );
    if (range.categoryId)
      parts.push(
        Prisma.sql`${Prisma.raw(`${alias}."categoryId"`)} = ${range.categoryId}`,
      );
    return parts;
  }

  /** The buyer of `o` bought a sold product of the same scope before the line `i`. */
  private priorProductSaleExists(range: ProductSalesRange): Prisma.Sql {
    const parts = this.soldItemBaseScope(range, 'pi');
    parts.push(Prisma.sql`pi."occurredAt" IS NOT NULL`);
    parts.push(Prisma.sql`pi."occurredAt" < i."occurredAt"`);
    return Prisma.sql`EXISTS (
      SELECT 1
      FROM "OrderItem" pi
      JOIN "Order" po ON po."id" = pi."orderId"
      WHERE ${Prisma.join(parts, ' AND ')}
        AND ${soldOrderSql('po')}
        AND po."clientId" = o."clientId"
    )`;
  }

  private bucketExpr(
    granularity: SeriesGranularity,
    timezone: string,
    column: 'o."occurredAt"' | 'i."occurredAt"',
  ): Prisma.Sql {
    const unit = Prisma.raw(`'${this.pgTruncUnit(granularity)}'`);
    const source = Prisma.raw(column);
    return Prisma.sql`(date_trunc(${unit}, (${source} AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})) AT TIME ZONE ${timezone}`;
  }

  private pgTruncUnit(granularity: SeriesGranularity): string {
    switch (granularity) {
      case SeriesGranularity.HOUR:
        return 'hour';
      case SeriesGranularity.DAY:
        return 'day';
      case SeriesGranularity.WEEK:
        return 'week';
      case SeriesGranularity.MONTH:
        return 'month';
      default: {
        const exhaustive: never = granularity;
        throw new Error(`Unhandled series granularity: ${exhaustive}`);
      }
    }
  }
}

function mapOrderClientRevenue(
  row:
    | { revenue: string; activeClients: bigint; sharedClients: bigint }
    | undefined,
): OrderClientRevenueTotals {
  if (!row) return emptyOrderClientRevenue();
  return {
    revenue: MoneyUtils.decimal(row.revenue),
    activeClients: Number(row.activeClients),
    sharedClients: Number(row.sharedClients),
  };
}

function mapProductSalesKpiSnapshot(
  row:
    | {
        revenue: string;
        grossProfit: string;
        buyerCount: bigint;
        repeatBuyerCount: bigint;
      }
    | undefined,
): ProductSalesKpiSnapshot {
  if (!row) return emptyProductSalesKpiSnapshot();
  return {
    revenue: MoneyUtils.decimal(row.revenue),
    grossProfit: MoneyUtils.decimal(row.grossProfit),
    buyerCount: Number(row.buyerCount),
    repeatBuyerCount: Number(row.repeatBuyerCount),
  };
}

function emptyOrderClientRevenue(): OrderClientRevenueTotals {
  return {
    revenue: MoneyUtils.decimal(0),
    activeClients: 0,
    sharedClients: 0,
  };
}

function emptyProductSalesKpiSnapshot(): ProductSalesKpiSnapshot {
  return {
    revenue: MoneyUtils.decimal(0),
    grossProfit: MoneyUtils.decimal(0),
    buyerCount: 0,
    repeatBuyerCount: 0,
  };
}
