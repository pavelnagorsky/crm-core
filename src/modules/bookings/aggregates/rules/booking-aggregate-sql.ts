import { BookingStatus, Prisma } from '@prisma/client';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { activeLocationSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { AggregateRange } from '../../interfaces/aggregate-range.interface.js';
import {
  catalogCategoryMatch,
  catalogItemMatch,
} from '../../utils/catalog-item-filter.js';

export function bookingWhereInput(
  range: AggregateRange,
  statuses?: BookingStatus[],
): Prisma.BookingWhereInput {
  const where: Prisma.BookingWhereInput = {
    locationId: { in: range.locationIds },
    deletedAt: null,
    location: ACTIVE_LOCATION_WHERE,
    startAt: { gte: range.from, lt: range.to },
  };
  if (statuses && statuses.length > 0) where.status = { in: statuses };
  const and: Prisma.BookingWhereInput[] = [];
  if (range.staffId)
    and.push({ items: { some: { staffId: range.staffId } } });
  if (range.catalogItemId) and.push(catalogItemMatch([range.catalogItemId]));
  if (range.categoryId) and.push(catalogCategoryMatch(range.categoryId));
  if (and.length) where.AND = and;
  return where;
}

export function whereClause(
  range: AggregateRange,
  statuses?: BookingStatus[],
  anchor: 'startAt' | 'createdAt' = 'startAt',
): Prisma.Sql {
  // startAt and createdAt are stored as naive `timestamp` in UTC. Cast the Date-typed bind
  // params to `timestamp` explicitly so the comparison stays on the indexed column and doesn't
  // depend on session TIMEZONE (Prisma binds Date as timestamptz).
  const anchorColumn = Prisma.raw(`b."${anchor}"`);
  const parts: Prisma.Sql[] = [
    activeLocationScope(range.locationIds),
    activeLocationSql(Prisma.sql`b."locationId"`),
    Prisma.sql`b."deletedAt" IS NULL`,
    Prisma.sql`${anchorColumn} >= ${range.from}::timestamptz AT TIME ZONE 'UTC'`,
    Prisma.sql`${anchorColumn} <  ${range.to}::timestamptz AT TIME ZONE 'UTC'`,
  ];
  if (statuses && statuses.length > 0) {
    parts.push(
      Prisma.sql`b."status"::text IN (${Prisma.join(statuses.map((s) => Prisma.sql`${s}`))})`,
    );
  }
  if (range.staffId) {
    parts.push(Prisma.sql`EXISTS (
      SELECT 1 FROM "BookingItem" bi
      WHERE bi."bookingId" = b."id" AND bi."staffId" = ${range.staffId}
    )`);
  }
  if (range.catalogItemId)
    parts.push(catalogItemSql(range.catalogItemId));
  if (range.categoryId) parts.push(catalogCategorySql(range.categoryId));
  return Prisma.join(parts, ' AND ');
}

function catalogItemSql(id: string): Prisma.Sql {
  return Prisma.sql`(
    (b."bundleId" IS NULL AND EXISTS (
      SELECT 1 FROM "BookingItem" bi
      WHERE bi."bookingId" = b."id" AND bi."serviceId" = ${id}
    ))
    OR b."bundleId" = ${id}
  )`;
}

function catalogCategorySql(categoryId: string): Prisma.Sql {
  return Prisma.sql`(
    (b."bundleId" IS NULL AND EXISTS (
      SELECT 1 FROM "BookingItem" bi
      JOIN "Service" s ON s."id" = bi."serviceId"
      WHERE bi."bookingId" = b."id" AND s."categoryId" = ${categoryId}
    ))
    OR b."bundleId" IN (SELECT "id" FROM "ServiceBundle" WHERE "categoryId" = ${categoryId})
  )`;
}

export function itemTotalsJoin(range: AggregateRange): Prisma.Sql {
  return Prisma.sql`
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(SUM(COALESCE(i."customPrice", i."chargedPrice")), 0) AS revenue,
        COALESCE(SUM(i."serviceDuration"), 0)::bigint AS duration
      FROM "BookingItem" i
      WHERE i."bookingId" = b."id"
        AND ${itemScopeClause(range, 'i')}
    ) item_totals ON TRUE
  `;
}

export function itemScopeClause(
  range: AggregateRange,
  itemAlias: 'i' | 'bi',
): Prisma.Sql {
  const parts: Prisma.Sql[] = [];
  const staffIdColumn = Prisma.raw(`${itemAlias}."staffId"`);
  const serviceIdColumn = Prisma.raw(`${itemAlias}."serviceId"`);

  if (range.staffId)
    parts.push(Prisma.sql`${staffIdColumn} = ${range.staffId}`);
  if (range.catalogItemId) {
    parts.push(Prisma.sql`(
      b."bundleId" = ${range.catalogItemId}
      OR (b."bundleId" IS NULL AND ${serviceIdColumn} = ${range.catalogItemId})
    )`);
  }
  if (range.categoryId) {
    parts.push(Prisma.sql`(
      b."bundleId" IN (SELECT "id" FROM "ServiceBundle" WHERE "categoryId" = ${range.categoryId})
      OR (
        b."bundleId" IS NULL
        AND ${serviceIdColumn} IN (SELECT "id" FROM "Service" WHERE "categoryId" = ${range.categoryId})
      )
    )`);
  }

  return parts.length > 0 ? Prisma.join(parts, ' AND ') : Prisma.sql`TRUE`;
}

export function activeLocationScope(locationIds: string[]): Prisma.Sql {
  return locationIds.length
    ? Prisma.sql`b."locationId" IN (${Prisma.join(locationIds)})`
    : Prisma.sql`FALSE`;
}

export function bookingItemTotalsJoin(): Prisma.Sql {
  return Prisma.sql`
    LEFT JOIN LATERAL (
      SELECT
        COALESCE(SUM(COALESCE(i."customPrice", i."chargedPrice")), 0) AS revenue,
        COALESCE(SUM(i."serviceDuration"), 0)::bigint AS duration
      FROM "BookingItem" i
      WHERE i."bookingId" = b."id"
    ) item_totals ON TRUE
  `;
}

/**
 * pgTruncUnit returns a value from a closed set ('hour'|'day'|'week'|'month'), so
 * Prisma.raw is safe here and lets the planner reuse the query plan across granularities.
 * startAt is stored as naive `timestamp` in UTC. First AT TIME ZONE 'UTC' tags it as
 * timestamptz, second AT TIME ZONE tz converts to wall-clock in the business timezone
 * for date_trunc, then the outer AT TIME ZONE tz maps the local midnight back to UTC.
 */
export function bucketExpr(
  granularity: SeriesGranularity,
  timezone: string,
  sourceAlias: 'b' | 'v' = 'b',
): Prisma.Sql {
  const trunc = Prisma.raw(`'${pgTruncUnit(granularity)}'`);
  const startAtColumn = Prisma.raw(`${sourceAlias}."startAt"`);
  return Prisma.sql`(date_trunc(${trunc}, (${startAtColumn} AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})) AT TIME ZONE ${timezone}`;
}

function pgTruncUnit(granularity: SeriesGranularity): string {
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
      const _exhaustive: never = granularity;
      throw new Error(`Unhandled series granularity: ${_exhaustive}`);
    }
  }
}
