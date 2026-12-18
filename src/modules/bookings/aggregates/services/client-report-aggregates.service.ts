import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { ClientMonthCohortRow } from '../../interfaces/client-month-cohort-row.interface.js';
import { ClientReportRange } from '../../interfaces/client-report-range.interface.js';
import { ClientReturnedTotals } from '../../interfaces/client-returned-totals.interface.js';
import { ClientVisitIntervalReport } from '../../interfaces/client-visit-interval-report.interface.js';
import { ClientVisitTotalsRow } from '../../interfaces/client-visit-totals-row.interface.js';
import { bookingItemKindSql } from '../rules/booking-item-kind.sql.js';
import { bucketExpr } from '../rules/booking-aggregate-sql.js';

/** The days after a first visit the "came again" shares are counted over. */
export const RETURN_WINDOWS_DAYS = [30, 60, 90] as const;

/**
 * Clients' visit history as the clients report reads it. Every query ranks the completed visits of the whole
 * brand per client (first, second, ...), then keeps the visits at the report's locations.
 */
@Injectable()
export class ClientReportAggregatesService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * New clients (first visit in the brand, not imported, at the location, in [from, to)) who came again within
   * `days`.
   * Clients whose `days` have not passed by `now` are left out: they could still come.
   */
  async returnedWithin(
    range: ClientReportRange,
    days: number,
    now: Date,
  ): Promise<ClientReturnedTotals> {
    const rows = await this.db.$queryRaw<
      Array<{ eligible: bigint; returned: bigint }>
    >(
      Prisma.sql`
        ${this.visitsCte(range, now)}
        SELECT COUNT(*) FILTER (WHERE ${this.elapsed(days, now)})::bigint AS eligible,
               COUNT(*) FILTER (
                 WHERE ${this.elapsed(days, now)} AND EXISTS (
                   SELECT 1 FROM visits n
                   WHERE n."clientId" = v."clientId" AND n.rn = 2
                     AND n."startAt" <= v."startAt" + make_interval(days => ${days})
                 )
               )::bigint AS returned
        FROM visits v
        WHERE v.rn = 1 AND NOT v.imported
          AND v."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          AND v."startAt" <  ${range.to}::timestamptz AT TIME ZONE 'UTC'
          AND ${this.atLocations(range)}
      `,
    );
    return {
      eligible: Number(rows[0]?.eligible ?? 0),
      returned: Number(rows[0]?.returned ?? 0),
    };
  }

  /**
   * Average calendar days (location clock) between a visit in [from, to) at the locations and the client's
   * previous visit, in total and per bucket. A client's first visit has no previous one and is left out.
   */
  async visitIntervals(
    range: ClientReportRange,
    granularity: SeriesGranularity,
  ): Promise<ClientVisitIntervalReport> {
    const local = (column: string) =>
      Prisma.sql`((v.${Prisma.raw(`"${column}"`)} AT TIME ZONE 'UTC') AT TIME ZONE ${range.timezone})::date`;
    const rows = await this.db.$queryRaw<
      Array<{ bucket: Date | null; avgDays: string | null; visits: bigint }>
    >(
      Prisma.sql`
        ${this.visitsCte(range, range.to)}
        SELECT ${bucketExpr(granularity, range.timezone, 'v')} AS bucket,
               AVG(${local('startAt')} - ${local('prevStart')})::text AS "avgDays",
               COUNT(*)::bigint AS visits
        FROM visits v
        WHERE v.rn > 1
          AND v."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          AND ${this.atLocations(range)}
        GROUP BY GROUPING SETS ((1), ())
        ORDER BY 1 ASC NULLS FIRST
      `,
    );
    const total = rows.find((row) => row.bucket == null);
    return {
      summary: {
        avgDays: Number(total?.avgDays ?? 0),
        visits: Number(total?.visits ?? 0),
      },
      series: rows
        .filter((row) => row.bucket != null)
        .map((row) => ({
          bucket: new Date(row.bucket!),
          avgDays: Number(row.avgDays ?? 0),
          visits: Number(row.visits),
        })),
    };
  }

  /**
   * New clients by the month of their first visit (at the locations, from `from`), and how many of them came
   * again within 30, 60 and 90 days. Months and follow-ups are counted to `now`; whether a window is closed is
   * the caller's rule.
   */
  async monthCohorts(
    range: ClientReportRange,
    now: Date,
  ): Promise<ClientMonthCohortRow[]> {
    const within = (days: number) => Prisma.sql`COUNT(*) FILTER (
      WHERE EXISTS (
        SELECT 1 FROM visits n
        WHERE n."clientId" = v."clientId" AND n.rn = 2
          AND n."startAt" <= v."startAt" + make_interval(days => ${days})
      )
    )::bigint`;
    const [d30, d60, d90] = RETURN_WINDOWS_DAYS;
    const rows = await this.db.$queryRaw<
      Array<{
        month: Date;
        newClients: bigint;
        returned30: bigint;
        returned60: bigint;
        returned90: bigint;
      }>
    >(
      Prisma.sql`
        ${this.visitsCte(range, now)}
        SELECT ${bucketExpr(SeriesGranularity.MONTH, range.timezone, 'v')} AS month,
               COUNT(*)::bigint AS "newClients",
               ${within(d30)} AS returned30,
               ${within(d60)} AS returned60,
               ${within(d90)} AS returned90
        FROM visits v
        WHERE v.rn = 1 AND NOT v.imported
          AND v."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          AND ${this.atLocations(range)}
        GROUP BY 1
        ORDER BY 1 ASC
      `,
    );
    return rows.map((row) => ({
      month: new Date(row.month),
      newClients: Number(row.newClients),
      returned30: Number(row.returned30),
      returned60: Number(row.returned60),
      returned90: Number(row.returned90),
    }));
  }

  /**
   * New clients (first visit in the brand, at the locations, in [from, to)) per master: a client counts for every
   * master with a service in that first visit.
   */
  async newClientsByStaff(range: ClientReportRange): Promise<Map<string, number>> {
    const rows = await this.db.$queryRaw<
      Array<{ staffId: string; newClients: bigint }>
    >(
      Prisma.sql`
        ${this.visitsCte(range, range.to)}
        SELECT i."staffId" AS "staffId",
               COUNT(DISTINCT v."clientId")::bigint AS "newClients"
        FROM visits v
        JOIN "BookingItem" i ON i."bookingId" = v."bookingId"
        WHERE v.rn = 1 AND NOT v.imported
          AND v."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          AND ${this.atLocations(range)}
          AND ${bookingItemKindSql('i', StaffKind.PERSON)}
        GROUP BY i."staffId"
      `,
    );
    return new Map(rows.map((row) => [row.staffId, Number(row.newClients)]));
  }

  /**
   * Clients whose first completed visit in the brand is in [from, to) at the locations, imported
   * clients included: the first-visit reward of the bonuses counts them so
   * (docs/loyalty-stage2-api.md, sections 2a and 7).
   */
  async firstVisitClientsCount(range: ClientReportRange): Promise<number> {
    const rows = await this.db.$queryRaw<Array<{ count: bigint }>>(
      Prisma.sql`
        ${this.visitsCte(range, range.to)}
        SELECT COUNT(*)::bigint AS count
        FROM visits v
        WHERE v.rn = 1
          AND v."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          AND ${this.atLocations(range)}
      `,
    );
    return Number(rows[0]?.count ?? 0);
  }

  /** Completed visits in [from, to) at the locations, summed per client. */
  async visitTotalsByClient(
    range: ClientReportRange,
  ): Promise<ClientVisitTotalsRow[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        clientId: string;
        firstName: string;
        lastName: string;
        visits: bigint;
        revenue: string;
        lastVisitAt: Date;
      }>
    >(
      Prisma.sql`
        SELECT b."clientId" AS "clientId",
               (array_agg(b."clientFirstName" ORDER BY b."startAt" DESC))[1] AS "firstName",
               (array_agg(b."clientLastName" ORDER BY b."startAt" DESC))[1] AS "lastName",
               COUNT(*)::bigint AS visits,
               COALESCE(SUM(item_totals.revenue), 0)::text AS revenue,
               MAX(b."startAt") AS "lastVisitAt"
        FROM "Booking" b
        LEFT JOIN LATERAL (
          SELECT COALESCE(SUM(COALESCE(i."customPrice", i."chargedPrice")), 0) AS revenue
          FROM "BookingItem" i WHERE i."bookingId" = b."id"
        ) item_totals ON TRUE
        WHERE b."clientId" IS NOT NULL
          AND b."locationId" IN (${Prisma.join(range.locationIds)})
          AND b."deletedAt" IS NULL
          AND b."status"::text = ${BookingStatus.COMPLETED}
          AND b."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          AND b."startAt" <  ${range.to}::timestamptz AT TIME ZONE 'UTC'
        GROUP BY b."clientId"
      `,
    );
    return rows.map((row) => ({
      clientId: row.clientId,
      firstName: row.firstName,
      lastName: row.lastName,
      visits: Number(row.visits),
      revenue: MoneyUtils.decimal(row.revenue),
      lastVisitAt: new Date(row.lastVisitAt),
    }));
  }

  /** The master each client's visits in [from, to) at the locations were mostly with, by name on the visit. */
  async favouriteStaffNames(
    range: ClientReportRange,
    clientIds: string[],
  ): Promise<Map<string, string>> {
    if (clientIds.length === 0) return new Map();
    const rows = await this.db.$queryRaw<
      Array<{ clientId: string; staffName: string }>
    >(
      Prisma.sql`
        SELECT b."clientId" AS "clientId",
               mode() WITHIN GROUP (ORDER BY i."staffName") AS "staffName"
        FROM "Booking" b
        JOIN "BookingItem" i ON i."bookingId" = b."id"
        WHERE b."clientId" IN (${Prisma.join(clientIds)})
          AND b."locationId" IN (${Prisma.join(range.locationIds)})
          AND b."deletedAt" IS NULL
          AND b."status"::text = ${BookingStatus.COMPLETED}
          AND b."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          AND b."startAt" <  ${range.to}::timestamptz AT TIME ZONE 'UTC'
        GROUP BY b."clientId"
      `,
    );
    return new Map(rows.map((row) => [row.clientId, row.staffName]));
  }

  /**
   * The completed visits of the brand's clients before `before`, numbered per client. A client is new on
   * visit 1 unless imported: an imported client is an old client of the salon.
   */
  private visitsCte(range: ClientReportRange, before: Date): Prisma.Sql {
    const brandLocations = range.brandLocationIds.length
      ? Prisma.sql`v0."locationId" IN (${Prisma.join(range.brandLocationIds)})`
      : Prisma.sql`FALSE`;
    return Prisma.sql`
      WITH visits AS (
        SELECT v0."id" AS "bookingId", v0."clientId", v0."locationId", v0."startAt",
               ROW_NUMBER() OVER w AS rn,
               LAG(v0."startAt") OVER w AS "prevStart",
               c."importedAt" IS NOT NULL AS imported
        FROM "Booking" v0
        JOIN "Client" c ON c."id" = v0."clientId"
        WHERE c."brandId" = ${range.brandId}
          AND ${brandLocations}
          AND v0."deletedAt" IS NULL
          AND v0."status"::text = ${BookingStatus.COMPLETED}
          AND v0."startAt" < ${before}::timestamptz AT TIME ZONE 'UTC'
        WINDOW w AS (PARTITION BY v0."clientId" ORDER BY v0."startAt" ASC, v0."id" ASC)
      )
    `;
  }

  private atLocations(range: ClientReportRange): Prisma.Sql {
    return range.locationIds.length
      ? Prisma.sql`v."locationId" IN (${Prisma.join(range.locationIds)})`
      : Prisma.sql`FALSE`;
  }

  /** The follow-up period of a first visit is over by `now`. */
  private elapsed(days: number, now: Date): Prisma.Sql {
    return Prisma.sql`v."startAt" + make_interval(days => ${days}) <= ${now}::timestamptz AT TIME ZONE 'UTC'`;
  }
}
