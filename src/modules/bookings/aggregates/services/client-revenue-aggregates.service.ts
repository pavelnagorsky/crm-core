import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { activeLocationSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { ClientRevenueBucketTotals } from '../../../../shared/interfaces/client-revenue-bucket-totals.interface.js';
import { ClientRevenueTotals } from '../../../../shared/interfaces/client-revenue-totals.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { ClientRevenueRange } from '../../interfaces/client-revenue-range.interface.js';
import { ClientRevenueSeriesRange } from '../../interfaces/client-revenue-series-range.interface.js';
import {
  bookingItemTotalsJoin,
  bucketExpr,
} from '../rules/booking-aggregate-sql.js';

@Injectable()
export class ClientRevenueAggregatesService {
  constructor(private readonly db: DatabaseService) {}

  async clientRevenue(range: ClientRevenueRange): Promise<ClientRevenueTotals> {
    if (range.locationIds.length === 0) return emptyClientRevenue();
    const rows = await this.db.$queryRaw<
      Array<{ revenue: string; activeClients: bigint }>
    >(
      Prisma.sql`
        SELECT COALESCE(SUM(item_totals.revenue), 0)::text AS revenue,
               COUNT(DISTINCT b."clientId")::bigint AS "activeClients"
        FROM "Booking" b
        ${bookingItemTotalsJoin()}
        WHERE ${this.clientRevenueWhere(range)}
      `,
    );
    return mapClientRevenueTotals(rows[0]);
  }

  async clientRevenueSeries(
    range: ClientRevenueSeriesRange,
  ): Promise<ClientRevenueBucketTotals[]> {
    if (range.locationIds.length === 0) return [];
    const rows = await this.db.$queryRaw<
      Array<{ bucket: Date; revenue: string; activeClients: bigint }>
    >(
      Prisma.sql`
        SELECT ${bucketExpr(range.granularity, range.timezone)} AS bucket,
               COALESCE(SUM(item_totals.revenue), 0)::text AS revenue,
               COUNT(DISTINCT b."clientId")::bigint AS "activeClients"
        FROM "Booking" b
        ${bookingItemTotalsJoin()}
        WHERE ${this.clientRevenueWhere(range)}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
    );
    return rows.map((row) => ({
      bucket: new Date(row.bucket),
      revenue: MoneyUtils.decimal(row.revenue),
      activeClients: Number(row.activeClients),
    }));
  }

  /** Completed-service clients in the window. Column: `clientId`. */
  clientRevenueClientIdsSql(range: ClientRevenueRange): Prisma.Sql {
    return Prisma.sql`
      SELECT b."clientId" AS "clientId"
      FROM "Booking" b
      WHERE ${this.clientRevenueWhere(range)}
    `;
  }

  /** Completed-service clients per bucket. Columns: `bucket`, `clientId`. */
  clientRevenueClientsByBucketSql(range: ClientRevenueSeriesRange): Prisma.Sql {
    return Prisma.sql`
      SELECT ${bucketExpr(range.granularity, range.timezone)} AS bucket,
             b."clientId" AS "clientId"
      FROM "Booking" b
      WHERE ${this.clientRevenueWhere(range)}
      GROUP BY 1, b."clientId"
    `;
  }

  private clientRevenueWhere(range: ClientRevenueRange): Prisma.Sql {
    if (range.locationIds.length === 0) return Prisma.sql`FALSE`;
    return Prisma.sql`
      b."locationId" IN (${Prisma.join(range.locationIds.map((id) => Prisma.sql`${id}`))})
      AND ${activeLocationSql(Prisma.sql`b."locationId"`)}
      AND b."deletedAt" IS NULL
      AND b."status"::text = ${BookingStatus.COMPLETED}
      AND b."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
      AND b."startAt" < ${range.to}::timestamptz AT TIME ZONE 'UTC'
    `;
  }
}

function mapClientRevenueTotals(
  row: { revenue: string; activeClients: bigint } | undefined,
): ClientRevenueTotals {
  if (!row) return emptyClientRevenue();
  return {
    revenue: MoneyUtils.decimal(row.revenue),
    activeClients: Number(row.activeClients),
  };
}

function emptyClientRevenue(): ClientRevenueTotals {
  return { revenue: MoneyUtils.decimal(0), activeClients: 0 };
}
