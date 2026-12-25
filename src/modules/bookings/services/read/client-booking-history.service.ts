import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  brandLocationJoinSql,
  clientHistorySummary,
  historyFilterSql,
  historyOrderSql,
  historyRowColumns,
} from '../../../../shared/client-history/client-history.sql.js';
import { paginationSql } from '../../../../shared/database/pagination/pagination-sql.js';
import { ClientHistoryPage } from '../../../../shared/client-history/interfaces/client-history-page.interface.js';
import { ClientHistorySqlTotal } from '../../../../shared/client-history/interfaces/client-history-sql-total.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { visitProductsNetSql } from '../../../orders/sql/order-line-return.sql.js';
import { paymentSummary } from '../../../payments/rules/payment-summary.rules.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { ClientBookingHistoryQuery } from '../../interfaces/client-booking-history-query.interface.js';
import { ClientBookingHistoryRow } from '../../interfaces/client-booking-history-row.interface.js';
import { ClientBookingHistorySqlRow } from '../../interfaces/client-booking-history-sql-row.interface.js';
import { BookingPaymentReadService } from './booking-payment-read.service.js';

type Scope = Pick<ClientBookingHistoryQuery, 'brandId' | 'clientId'> &
  Partial<ClientBookingHistoryQuery>;

/**
 * Bookings of a client across the active locations of the brand, read for the client card.
 * The amount of a visit is its services (`customPrice ?? chargedPrice`) plus the products sold
 * in it; a page and its totals come from one SQL fragment, so a row and a total agree.
 * Only completed visits count toward the totals.
 */
@Injectable()
export class ClientBookingHistoryService {
  constructor(
    private readonly db: DatabaseService,
    private readonly payments: BookingPaymentReadService,
  ) {}

  async bookings(
    query: ClientBookingHistoryQuery,
  ): Promise<ClientHistoryPage<ClientBookingHistoryRow>> {
    const visits = this.visitsSql(query);
    const [page, groups] = await Promise.all([
      this.db.$queryRaw<ClientBookingHistorySqlRow[]>(Prisma.sql`
        WITH ${visits}
        SELECT "id", "currency", "amount"::text AS "amount", "products"::text AS "products"
        FROM visits r
        ${historyOrderSql(query, historyRowColumns('startAt'))}
        ${paginationSql(query)}
      `),
      this.db.$queryRaw<ClientHistorySqlTotal[]>(Prisma.sql`
        WITH ${visits}
        SELECT "currency", ("status" = 'COMPLETED') AS "counted", COUNT(*)::int AS "count",
               COALESCE(SUM("amount"), 0)::text AS "amount"
        FROM visits
        GROUP BY "currency", ("status" = 'COMPLETED')
      `),
    ]);
    return {
      items: await this.rows(page),
      ...clientHistorySummary(groups),
    };
  }

  /** Bookings without filters. */
  async count(brandId: string, clientId: string): Promise<number> {
    const rows = await this.db.$queryRaw<Array<{ count: number }>>(Prisma.sql`
      WITH ${this.visitsSql({ brandId, clientId })}
      SELECT COUNT(*)::int AS "count" FROM visits
    `);
    return rows[0].count;
  }

  /** Locations where the client has a booking. */
  async locationIds(brandId: string, clientId: string): Promise<string[]> {
    const rows = await this.db.$queryRaw<Array<{ locationId: string }>>(
      Prisma.sql`
        WITH ${this.visitsSql({ brandId, clientId })}
        SELECT DISTINCT "locationId" FROM visits
      `,
    );
    return rows.map((row) => row.locationId);
  }

  /** Staff of each booking, keyed by booking id; unknown bookings are absent. */
  async staffIdsByBookings(
    bookingIds: readonly string[],
  ): Promise<Map<string, string[]>> {
    const ids = [...new Set(bookingIds)];
    if (ids.length === 0) return new Map();
    const items = await this.db.bookingItem.findMany({
      where: { bookingId: { in: ids } },
      select: { bookingId: true, staffId: true },
    });
    const byBooking = new Map<string, string[]>();
    for (const item of items)
      byBooking.set(item.bookingId, [
        ...(byBooking.get(item.bookingId) ?? []),
        item.staffId,
      ]);
    return byBooking;
  }

  /** `visits` of a `WITH`: bookings of the client, not deleted, in active locations of the brand. */
  private visitsSql(query: Scope): Prisma.Sql {
    return Prisma.sql`visits AS (
      SELECT b."id", b."locationId", b."startAt", b."status"::text AS "status", l."currency",
             s."services" + CASE WHEN b."status"::text = 'COMPLETED' THEN p."products" ELSE 0 END AS "amount",
             CASE WHEN b."status"::text = 'COMPLETED' THEN p."products" ELSE 0 END AS "products"
      FROM "Booking" b
      ${brandLocationJoinSql(Prisma.sql`b."locationId"`, query.brandId)}
      CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(COALESCE(bi."customPrice", bi."chargedPrice")), 0) AS "services"
        FROM "BookingItem" bi
        WHERE bi."bookingId" = b."id"
      ) s
      CROSS JOIN LATERAL (SELECT ${visitProductsNetSql(Prisma.sql`b."id"`)} AS "products") p
      WHERE b."clientId" = ${query.clientId}
        AND b."deletedAt" IS NULL
        ${query.status ? Prisma.sql`AND b."status"::text = ${query.status}` : Prisma.empty}
        ${historyFilterSql(query, { locationId: Prisma.sql`b."locationId"`, date: Prisma.sql`b."startAt"` })}
    )`;
  }

  /** Titles, staff and payment of the bookings of a page; the amounts are the page's own. */
  private async rows(
    page: ClientBookingHistorySqlRow[],
  ): Promise<ClientBookingHistoryRow[]> {
    if (page.length === 0) return [];
    const bookings = await this.db.booking.findMany({
      where: { id: { in: page.map((row) => row.id) } },
      include: { items: { orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } },
    });
    const byId = new Map(bookings.map((booking) => [booking.id, booking]));
    const summaries = await this.payments.summaries(
      bookings.filter((booking) => booking.status === BookingStatus.COMPLETED),
    );
    return page.map((row) => {
      const booking = byId.get(row.id)!;
      const summary = summaries.get(booking.id);
      return {
        id: booking.id,
        version: booking.version,
        locationId: booking.locationId,
        currency: row.currency,
        startAt: booking.startAt,
        endAt: booking.endAt,
        status: booking.status as BookingStatus,
        services: booking.items.map((item) => item.serviceTitle),
        staff: [...new Set(booking.items.map((item) => item.staffName))],
        staffIds: [...new Set(booking.items.map((item) => item.staffId))],
        payment: summary
          ? paymentSummary(summary.amountDue, summary.totals, summary.tracked)
          : null,
        amount: MoneyUtils.decimal(row.amount),
        products: MoneyUtils.decimal(row.products),
      };
    });
  }
}
