import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import {
  brandLocationJoinSql,
  clientHistorySummary,
  historyFilterSql,
  historyOrderSql,
  historyRowColumns,
} from '../../../shared/client-history/client-history.sql.js';
import { paginationSql } from '../../../shared/database/pagination/pagination-sql.js';
import { ClientHistoryPage } from '../../../shared/client-history/interfaces/client-history-page.interface.js';
import { ClientHistoryQuery } from '../../../shared/client-history/interfaces/client-history-query.interface.js';
import { ClientHistorySqlTotal } from '../../../shared/client-history/interfaces/client-history-sql-total.interface.js';
import { MoneyUtils } from '../../../shared/money/money.utils.js';
import { PaymentMethod } from '../enums/payment-method.enum.js';
import { PaymentType } from '../enums/payment-type.enum.js';
import { ClientPaymentRow } from '../interfaces/client-payment-row.interface.js';
import { ClientPaymentSqlRow } from '../interfaces/client-payment-sql-row.interface.js';

type Scope = Pick<ClientHistoryQuery, 'brandId' | 'clientId'> &
  Partial<ClientHistoryQuery>;

/**
 * Journal records of the orders of a client, read for the client card: active records only,
 * voided ones are hidden. A row shows a positive amount; the totals are payments minus refunds
 * of money only (CASH and CARD): certificate records are listed but are not money.
 */
@Injectable()
export class ClientPaymentHistoryService {
  constructor(private readonly db: DatabaseService) {}

  async payments(
    query: ClientHistoryQuery,
  ): Promise<ClientHistoryPage<ClientPaymentRow>> {
    const payments = this.paymentsSql(query);
    const [rows, groups] = await Promise.all([
      this.db.$queryRaw<ClientPaymentSqlRow[]>(Prisma.sql`
        WITH ${payments}
        SELECT "id", "locationId", "currency", "occurredAt", "type", "method",
               "amount"::text AS "amount", "orderId", "orderOccurredAt", "bookingId",
               "bookingStartAt", "titles"
        FROM payments r
        ${historyOrderSql(query, historyRowColumns('occurredAt'))}
        ${paginationSql(query)}
      `),
      this.db.$queryRaw<ClientHistorySqlTotal[]>(Prisma.sql`
        WITH ${payments}
        SELECT "currency", true AS "counted", COUNT(*)::int AS "count",
               COALESCE(SUM("signedAmount") FILTER (WHERE "method" IN ('CASH', 'CARD')), 0)::text AS "amount"
        FROM payments
        GROUP BY "currency"
      `),
    ]);
    return {
      items: rows.map((row) => ({
        id: row.id,
        locationId: row.locationId,
        currency: row.currency,
        occurredAt: row.occurredAt,
        type: row.type as PaymentType,
        method: row.method as PaymentMethod,
        amount: MoneyUtils.decimal(row.amount),
        orderId: row.orderId,
        orderOccurredAt: row.orderOccurredAt,
        bookingId: row.bookingId,
        bookingStartAt: row.bookingStartAt,
        titles: row.titles,
      })),
      ...clientHistorySummary(groups),
    };
  }

  /** Rows of the list without filters. */
  async count(brandId: string, clientId: string): Promise<number> {
    const rows = await this.db.$queryRaw<Array<{ count: number }>>(Prisma.sql`
      WITH ${this.paymentsSql({ brandId, clientId })}
      SELECT COUNT(*)::int AS "count" FROM payments
    `);
    return rows[0].count;
  }

  /** Locations where the client has an active journal record. */
  async locationIds(brandId: string, clientId: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<Array<{ locationId: string }>>(
      Prisma.sql`
        WITH ${this.paymentsSql({ brandId, clientId })}
        SELECT DISTINCT "locationId" FROM payments
      `,
    );
    return rows.map((row) => row.locationId);
  }

  /** `payments` of a `WITH`: active records of the orders of the client. */
  private paymentsSql(query: Scope): Prisma.Sql {
    return Prisma.sql`payments AS (
      SELECT p."id", p."locationId", p."currency", p."occurredAt",
             p."type"::text AS "type", p."method"::text AS "method", p."amount",
             CASE WHEN p."type"::text = 'REFUND' THEN -p."amount" ELSE p."amount" END AS "signedAmount",
             p."orderId", o."occurredAt" AS "orderOccurredAt",
             pb."id" AS "bookingId", pb."startAt" AS "bookingStartAt",
             ARRAY(
               SELECT oi."title" FROM "OrderItem" oi
               WHERE oi."orderId" = p."orderId" AND oi."status"::text = 'CONFIRMED'
               ORDER BY oi."createdAt", oi."id"
             ) AS "titles"
      FROM "Payment" p
      JOIN "Order" o ON o."id" = p."orderId"
      ${brandLocationJoinSql(Prisma.sql`p."locationId"`, query.brandId)}
      LEFT JOIN "Booking" pb ON pb."id" = o."bookingId"
      WHERE o."clientId" = ${query.clientId}
        AND p."voidedAt" IS NULL
        ${historyFilterSql(query, { locationId: Prisma.sql`p."locationId"`, date: Prisma.sql`p."occurredAt"` })}
    )`;
  }
}
