import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { LocationService } from '../../../location/services/location.service.js';
import { ClientCohortBucket } from '../../interfaces/client-cohort-bucket.interface.js';
import { ClientCohortReport } from '../../interfaces/client-cohort-report.interface.js';
import { ClientCohortSeriesRange } from '../../interfaces/client-cohort-series-range.interface.js';
import { ClientCohortSummary } from '../../interfaces/client-cohort-summary.interface.js';
import { ClientRecencyBound } from '../../interfaces/client-recency-bound.interface.js';
import { ClientRecencyRow } from '../../interfaces/client-recency-row.interface.js';
import {
  CLIENT_RECENCY_BOUNDS,
  isClientRecencyBucket,
  recencyCutoff,
} from '../../rules/client-recency.rules.js';
import {
  activeLocationScope,
  bookingItemTotalsJoin,
  bucketExpr,
} from '../rules/booking-aggregate-sql.js';

@Injectable()
export class ClientCohortAggregatesService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
  ) {}

  /**
   * Completed-visit cohort for [from, to). A visit is "new" when it is the client's
   * first completed visit ever and the client was not imported (an imported client is an
   * old client of the salon); other completed visits are "returning". Rank is computed
   * from history before `to`, then the window is applied - filtering the window first
   * would mark every client's first in-range visit as new.
   * The grand total row is the summary and each bucket row is the series. A previous
   * period needs its own call: visit rank is relative to that period's `to`.
   */
  async clientCohort(
    range: ClientCohortSeriesRange,
  ): Promise<ClientCohortReport> {
    const locationIds = (await this.locations.listByBrand(range.brandId)).map(
      (location) => location.id,
    );
    const rows = await this.db.$queryRaw<
      Array<{
        bucket: Date | null;
        newVisits: bigint;
        returningVisits: bigint;
        activeClients: bigint;
        revenue: string;
      }>
    >(
      Prisma.sql`
        ${this.completedVisitsCte(range.brandId, range.to, locationIds)}
        SELECT
          ${bucketExpr(range.granularity, range.timezone, 'v')} AS bucket,
          ${this.cohortAggregates()}
        FROM visits v
        WHERE v."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
          ${this.shownLocations(range.locationIds)}
        GROUP BY GROUPING SETS ((1), ())
        ORDER BY 1 ASC NULLS FIRST
      `,
    );
    const summaryRow = rows.find((row) => row.bucket == null);
    const series: ClientCohortBucket[] = [];
    for (const row of rows) {
      if (row.bucket == null) continue;
      series.push(
        mapCohortBucket({
          bucket: row.bucket,
          newVisits: row.newVisits,
          returningVisits: row.returningVisits,
          activeClients: row.activeClients,
          revenue: row.revenue,
        }),
      );
    }
    return { summary: mapCohortSummary(summaryRow), series };
  }

  /**
   * Clients grouped by how many calendar days passed between their last completed
   * visit and `asOf`. Comparisons match `matchesRecencyBound`.
   */
  async clientRecency(
    brandId: string,
    asOf: Date,
    timezone: string,
  ): Promise<ClientRecencyRow[]> {
    const locationIds = (await this.locations.listByBrand(brandId)).map(
      (location) => location.id,
    );
    const rows = await this.db.$queryRaw<
      Array<{
        bucket: string;
        clients: bigint;
        visits: bigint;
        revenue: string;
      }>
    >(
      Prisma.sql`
        WITH last_visits AS (
          SELECT
            MAX(b."startAt") AS "lastVisit",
            COUNT(*)::bigint AS visits,
            COALESCE(SUM(item_totals.revenue), 0) AS revenue
          FROM "Booking" b
          JOIN "Client" c ON c."id" = b."clientId"
          ${bookingItemTotalsJoin()}
          WHERE c."brandId" = ${brandId}
            AND ${activeLocationScope(locationIds)}
            AND b."deletedAt" IS NULL
            AND b."status"::text = ${BookingStatus.COMPLETED}
            AND b."startAt" < ${asOf}::timestamptz AT TIME ZONE 'UTC'
          GROUP BY b."clientId"
        )
        SELECT
          bucket,
          COUNT(*)::bigint AS clients,
          COALESCE(SUM(visits), 0)::bigint AS visits,
          COALESCE(SUM(revenue), 0)::text AS revenue
        FROM (
          SELECT
            visits,
            revenue,
            CASE
              ${this.recencyCase(asOf, timezone)}
              ELSE NULL
            END AS bucket
          FROM last_visits
        ) tagged
        WHERE bucket IS NOT NULL
        GROUP BY bucket
      `,
    );
    return rows.flatMap((row) => {
      if (!isClientRecencyBucket(row.bucket)) return [];
      return [
        {
          bucket: row.bucket,
          clients: Number(row.clients),
          visits: Number(row.visits),
          revenue: MoneyUtils.decimal(row.revenue),
        },
      ];
    });
  }

  private cohortAggregates(): Prisma.Sql {
    return Prisma.sql`
      COUNT(*) FILTER (WHERE visit_rank = 1 AND NOT imported)::bigint AS "newVisits",
      COUNT(*) FILTER (WHERE visit_rank > 1 OR imported)::bigint AS "returningVisits",
      COUNT(DISTINCT "clientId")::bigint AS "activeClients",
      COALESCE(SUM(revenue), 0)::text AS revenue
    `;
  }

  private shownLocations(locationIds: string[] | undefined): Prisma.Sql {
    if (!locationIds) return Prisma.empty;
    return locationIds.length
      ? Prisma.sql`AND v."locationId" IN (${Prisma.join(locationIds)})`
      : Prisma.sql`AND FALSE`;
  }

  private completedVisitsCte(
    brandId: string,
    before: Date,
    locationIds: string[],
  ): Prisma.Sql {
    return Prisma.sql`
      WITH visits AS (
        SELECT
          b."clientId",
          b."locationId",
          b."startAt",
          item_totals.revenue AS revenue,
          ROW_NUMBER() OVER (PARTITION BY b."clientId" ORDER BY b."startAt" ASC, b."id" ASC) AS visit_rank,
          c."importedAt" IS NOT NULL AS imported
        FROM "Booking" b
        JOIN "Client" c ON c."id" = b."clientId"
        ${bookingItemTotalsJoin()}
        WHERE c."brandId" = ${brandId}
          AND ${activeLocationScope(locationIds)}
          AND b."deletedAt" IS NULL
          AND b."status"::text = ${BookingStatus.COMPLETED}
          AND b."startAt" < ${before}::timestamptz AT TIME ZONE 'UTC'
      )
    `;
  }

  private recencyCase(asOf: Date, timezone: string): Prisma.Sql {
    const branches = CLIENT_RECENCY_BOUNDS.map((bound) =>
      this.recencyBranch(asOf, timezone, bound),
    );
    return Prisma.join(branches, ' ');
  }

  private recencyBranch(
    asOf: Date,
    timezone: string,
    bound: ClientRecencyBound,
  ): Prisma.Sql {
    const minCutoff = recencyCutoff(asOf, bound.minDays, timezone);
    if (bound.maxDays == null) {
      return Prisma.sql`WHEN "lastVisit" < ${minCutoff}::timestamptz AT TIME ZONE 'UTC' THEN ${bound.bucket}`;
    }
    const maxCutoff = recencyCutoff(asOf, bound.maxDays, timezone);
    return Prisma.sql`WHEN "lastVisit" < ${minCutoff}::timestamptz AT TIME ZONE 'UTC' AND "lastVisit" >= ${maxCutoff}::timestamptz AT TIME ZONE 'UTC' THEN ${bound.bucket}`;
  }
}

function mapCohortBucket(row: {
  bucket: Date;
  newVisits: bigint;
  returningVisits: bigint;
  activeClients: bigint;
  revenue: string;
}): ClientCohortBucket {
  return {
    bucket: new Date(row.bucket),
    newVisits: Number(row.newVisits),
    returningVisits: Number(row.returningVisits),
    activeClients: Number(row.activeClients),
    revenue: MoneyUtils.decimal(row.revenue),
  };
}

function mapCohortSummary(
  row:
    | {
        newVisits: bigint;
        returningVisits: bigint;
        activeClients: bigint;
        revenue: string;
      }
    | undefined,
): ClientCohortSummary {
  if (!row) {
    return {
      newVisits: 0,
      returningVisits: 0,
      activeClients: 0,
      revenue: MoneyUtils.decimal(0),
    };
  }
  return {
    newVisits: Number(row.newVisits),
    returningVisits: Number(row.returningVisits),
    activeClients: Number(row.activeClients),
    revenue: MoneyUtils.decimal(row.revenue),
  };
}
