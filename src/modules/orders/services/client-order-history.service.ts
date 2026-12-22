import { Injectable } from '@nestjs/common';
import {
  OrderItemStatus,
  OrderItemType,
  OrderReturnStatus,
  OrderStatus,
  Prisma,
  ProductUnit,
} from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import {
  brandLocationJoinSql,
  clientHistorySummary,
  historyFilterSql,
  historyOrderSql,
  historyRowColumns,
} from '../../../shared/client-history/client-history.sql.js';
import { paginationSql } from '../../../shared/database/pagination/pagination-sql.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { ClientHistoryPage } from '../../../shared/client-history/interfaces/client-history-page.interface.js';
import { ClientHistoryQuery } from '../../../shared/client-history/interfaces/client-history-query.interface.js';
import { ClientHistorySqlTotal } from '../../../shared/client-history/interfaces/client-history-sql-total.interface.js';
import { paymentSummary } from '../../payments/rules/payment-summary.rules.js';
import { ClientProductRow } from '../interfaces/client-product-row.interface.js';
import { ClientProductSqlRow } from '../interfaces/client-product-sql-row.interface.js';
import { ClientSaleItem } from '../interfaces/client-sale-item.interface.js';
import { ClientSaleRow } from '../interfaces/client-sale-row.interface.js';
import { ClientSaleSqlRow } from '../interfaces/client-sale-sql-row.interface.js';
import { OrderPaymentView } from '../interfaces/order-payment-view.interface.js';
import { OrderPaymentsFacade } from '../order-payments.facade.js';
import { orderAmountDue } from '../rules/order-payment-due.rules.js';
import {
  completedVisitSql,
  orderLineReturnedQuantitySql,
  orderLineReturnedSql,
} from '../sql/order-line-return.sql.js';

const saleOrderInclude = {
  items: {
    where: {
      status: { in: [OrderItemStatus.CONFIRMED, OrderItemStatus.REVERSED] },
    },
    include: { returnItems: { include: { return: true } } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
} satisfies Prisma.OrderInclude;

type SaleOrder = Prisma.OrderGetPayload<{ include: typeof saleOrderInclude }>;
type SaleLine = SaleOrder['items'][number];
type Scope = Pick<ClientHistoryQuery, 'brandId' | 'clientId'> &
  Partial<ClientHistoryQuery>;

/**
 * Sales and sold products of a client, read for the client card. A sale is an order of the
 * client that is not a completed visit: the products of a completed visit belong to the visit,
 * so each sold product is counted once. A page and its totals come from one SQL fragment per
 * list, so a row amount and a total are the same expression.
 */
@Injectable()
export class ClientOrderHistoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly payments: OrderPaymentsFacade,
  ) {}

  async sales(
    query: ClientHistoryQuery,
  ): Promise<ClientHistoryPage<ClientSaleRow>> {
    const sales = this.salesSql(query);
    const [page, groups] = await Promise.all([
      this.db.$queryRaw<ClientSaleSqlRow[]>(Prisma.sql`
        WITH ${sales}
        SELECT "id", "amount"::text AS "amount", "returned"::text AS "returned"
        FROM sales r
        ${historyOrderSql(query, historyRowColumns('occurredAt'))}
        ${paginationSql(query)}
      `),
      this.db.$queryRaw<ClientHistorySqlTotal[]>(Prisma.sql`
        WITH ${sales}
        SELECT "currency", ("status" = 'ACTIVE') AS "counted", COUNT(*)::int AS "count",
               COALESCE(SUM("amount"), 0)::text AS "amount"
        FROM sales
        GROUP BY "currency", ("status" = 'ACTIVE')
      `),
    ]);
    return {
      items: await this.saleRows(page),
      ...clientHistorySummary(groups),
    };
  }

  async products(
    query: ClientHistoryQuery,
  ): Promise<ClientHistoryPage<ClientProductRow>> {
    const products = this.productsSql(query);
    const [rows, groups] = await Promise.all([
      this.db.$queryRaw<ClientProductSqlRow[]>(Prisma.sql`
        WITH ${products}
        SELECT "id", "orderId", "locationId", "currency", "occurredAt", "title",
               "quantity"::text AS "quantity", "unit", "returnedQuantity"::text AS "returnedQuantity",
               "returned"::text AS "returned", "amount"::text AS "amount", "bookingId"
        FROM products r
        ${historyOrderSql(query, historyRowColumns('occurredAt'))}
        ${paginationSql(query)}
      `),
      this.db.$queryRaw<ClientHistorySqlTotal[]>(Prisma.sql`
        WITH ${products}
        SELECT "currency", true AS "counted", COUNT(*)::int AS "count",
               COALESCE(SUM("amount"), 0)::text AS "amount"
        FROM products
        GROUP BY "currency"
      `),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        orderId: row.orderId,
        locationId: row.locationId,
        currency: row.currency,
        occurredAt: row.occurredAt,
        title: row.title,
        quantity: MoneyUtils.decimal(row.quantity),
        unit: row.unit as ProductUnit | null,
        returnedQuantity: MoneyUtils.decimal(row.returnedQuantity),
        returned: MoneyUtils.decimal(row.returned),
        amount: MoneyUtils.decimal(row.amount),
        bookingId: row.bookingId,
      })),
      ...clientHistorySummary(groups),
    };
  }

  /** Rows of the lists of sales and products without filters. */
  async counts(
    brandId: string,
    clientId: string,
  ): Promise<{ sales: number; products: number }> {
    const scope = { brandId, clientId };
    const [sales, products] = await Promise.all([
      this.db.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        WITH ${this.salesSql(scope)} SELECT COUNT(*)::int AS "count" FROM sales
      `),
      this.db.$queryRaw<Array<{ count: number }>>(Prisma.sql`
        WITH ${this.productsSql(scope)} SELECT COUNT(*)::int AS "count" FROM products
      `),
    ]);
    return { sales: sales[0].count, products: products[0].count };
  }

  /** Locations where the client has a sale or a sold product. */
  async locationIds(brandId: string, clientId: string): Promise<string[]> {
    const scope = { brandId, clientId };
    const rows = await this.db.$queryRaw<Array<{ locationId: string }>>(
      Prisma.sql`
        WITH ${this.salesSql(scope)}, ${this.productsSql(scope)}
        SELECT "locationId" FROM sales
        UNION
        SELECT "locationId" FROM products
      `,
    );
    return rows.map((row) => row.locationId);
  }

  /** `sales` of a `WITH`: orders of the client that are not a completed visit. */
  private salesSql(query: Scope): Prisma.Sql {
    return Prisma.sql`sales AS (
      SELECT o."id", o."locationId", o."occurredAt", o."currency", o."status"::text AS "status",
             CASE WHEN o."status"::text = 'ACTIVE' THEN n."gross" - n."returned" ELSE 0 END AS "amount",
             CASE WHEN o."status"::text = 'ACTIVE' THEN n."returned" ELSE 0 END AS "returned"
      FROM "Order" o
      ${brandLocationJoinSql(Prisma.sql`o."locationId"`, query.brandId)}
      CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(oi."lineTotal"), 0) AS "gross",
               COALESCE(SUM(${orderLineReturnedSql(Prisma.sql`oi."id"`)}), 0) AS "returned"
        FROM "OrderItem" oi
        WHERE oi."orderId" = o."id"
          AND oi."type"::text = 'PRODUCT' AND oi."status"::text = 'CONFIRMED'
      ) n
      WHERE o."clientId" = ${query.clientId}
        AND (o."bookingId" IS NULL OR NOT ${completedVisitSql(Prisma.sql`o."bookingId"`)})
        AND (
          EXISTS (
            SELECT 1 FROM "OrderItem" ci
            WHERE ci."orderId" = o."id"
              AND ci."type"::text = 'PRODUCT' AND ci."status"::text = 'CONFIRMED'
          )
          OR (
            o."status"::text = 'VOIDED'
            AND EXISTS (
              SELECT 1 FROM "OrderItem" ci
              WHERE ci."orderId" = o."id"
                AND ci."type"::text = 'PRODUCT' AND ci."confirmedAt" IS NOT NULL
            )
          )
        )
        ${historyFilterSql(query, { locationId: Prisma.sql`o."locationId"`, date: Prisma.sql`o."occurredAt"` })}
    )`;
  }

  /** `products` of a `WITH`: confirmed product lines of active orders of the client. */
  private productsSql(query: Scope): Prisma.Sql {
    return Prisma.sql`products AS (
      SELECT oi."id", oi."orderId", o."locationId", o."currency",
             COALESCE(vb."startAt", o."occurredAt") AS "occurredAt",
             oi."title", oi."quantity", oi."unit"::text AS "unit",
             ${orderLineReturnedQuantitySql(Prisma.sql`oi."id"`)} AS "returnedQuantity",
             ${orderLineReturnedSql(Prisma.sql`oi."id"`)} AS "returned",
             oi."lineTotal" - ${orderLineReturnedSql(Prisma.sql`oi."id"`)} AS "amount",
             vb."id" AS "bookingId"
      FROM "OrderItem" oi
      JOIN "Order" o ON o."id" = oi."orderId" AND o."status"::text = 'ACTIVE'
      ${brandLocationJoinSql(Prisma.sql`o."locationId"`, query.brandId)}
      LEFT JOIN "Booking" vb ON vb."id" = o."bookingId"
        AND vb."status"::text = 'COMPLETED' AND vb."deletedAt" IS NULL
      WHERE o."clientId" = ${query.clientId}
        AND oi."type"::text = 'PRODUCT' AND oi."status"::text = 'CONFIRMED'
        ${historyFilterSql(query, { locationId: Prisma.sql`o."locationId"`, date: Prisma.sql`COALESCE(vb."startAt", o."occurredAt")` })}
    )`;
  }

  /** Items, sellers and payment of the sales of a page; the amounts are the page's own. */
  private async saleRows(page: ClientSaleSqlRow[]): Promise<ClientSaleRow[]> {
    if (page.length === 0) return [];
    const orders = await this.db.order.findMany({
      where: { id: { in: page.map((row) => row.id) } },
      include: saleOrderInclude,
    });
    const byId = new Map(orders.map((order) => [order.id, order]));
    const views = await this.paymentViews(orders);
    return page.map((row) => {
      const order = byId.get(row.id)!;
      const lines = order.items.filter((line) => isShownLine(order, line));
      const view = views.get(order.id);
      return {
        id: order.id,
        locationId: order.locationId,
        currency: order.currency,
        occurredAt: order.occurredAt,
        status: order.status,
        items: lines.map(saleItem),
        sellers: [
          ...new Set(
            lines.flatMap((line) => (line.sellerName ? [line.sellerName] : [])),
          ),
        ],
        payment: paymentSummary(
          orderAmountDue(order),
          view?.totals,
          view?.tracked ?? false,
        ),
        amount: MoneyUtils.decimal(row.amount),
        returned: MoneyUtils.decimal(row.returned),
      };
    });
  }

  private async paymentViews(
    orders: readonly SaleOrder[],
  ): Promise<Map<string, OrderPaymentView>> {
    const byLocation = new Map<string, SaleOrder[]>();
    for (const order of orders)
      byLocation.set(order.locationId, [
        ...(byLocation.get(order.locationId) ?? []),
        order,
      ]);
    const views = await Promise.all(
      [...byLocation].map(([locationId, list]) =>
        this.payments.paymentViews(locationId, list),
      ),
    );
    return new Map(views.flatMap((view) => [...view]));
  }
}

/** Lines of a sale as the list shows them: sold lines of an active order, confirmed ones of a voided order. */
function isShownLine(order: SaleOrder, line: SaleLine): boolean {
  if (line.type !== OrderItemType.PRODUCT) return false;
  return order.status === OrderStatus.ACTIVE
    ? line.status === OrderItemStatus.CONFIRMED
    : line.confirmedAt !== null;
}

function saleItem(line: SaleLine): ClientSaleItem {
  const returnedQuantity = line.returnItems.reduce(
    (sum, item) =>
      item.return.status === OrderReturnStatus.POSTED
        ? sum.plus(item.quantity)
        : sum,
    MoneyUtils.decimal(0),
  );
  return {
    title: line.title,
    quantity: line.quantity,
    returnedQuantity,
    unit: line.unit,
  };
}
