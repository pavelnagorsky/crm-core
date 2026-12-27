import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { paginationSql } from '../../../shared/database/pagination/pagination-sql.js';
import { OrderDirection } from '../../../shared/enums/order-direction.enum.js';
import { PlatformUserOrderBy } from '../enums/platform-user-order-by.enum.js';
import { KeyCount } from '../interfaces/key-count.interface.js';
import { PlatformUserFilter } from '../interfaces/platform-user-filter.interface.js';
import { PlatformUserRow } from '../interfaces/platform-user-row.interface.js';
import { PlatformUserSummary } from '../interfaces/platform-user-summary.interface.js';
import {
  filterSql,
  INVITED_SQL,
  SEGMENT_SQL,
  SIGN_UP_METHOD_SQL,
  SIGN_UP_ORIGIN_SQL,
} from './platform-user-sql.js';

const DAY_MS = 86_400_000;

const ORDER_COLUMNS: Record<PlatformUserOrderBy, Prisma.Sql> = {
  [PlatformUserOrderBy.NAME]: Prisma.sql`nullif(lower(concat_ws(' ', u."firstName", u."lastName")), '')`,
  [PlatformUserOrderBy.LAST_SEEN_AT]: Prisma.sql`u."lastSeenAt"`,
  [PlatformUserOrderBy.CREATED_AT]: Prisma.sql`u."createdAt"`,
};

const COLUMNS = Prisma.sql`
  u."id", u."firstName", u."lastName", u."email", u."phone", u."role",
  u."emailVerifiedAt", u."phoneVerifiedAt", u."signUpMethod", u."signUpSource",
  u."signUpSourceDetail", u."signUpCampaign", u."lastSeenAt", u."createdAt",
  ${SEGMENT_SQL} AS "segment", ${INVITED_SQL} AS "invited"`;

@Injectable()
export class PlatformUserQueries {
  constructor(private readonly db: DatabaseService) {}

  async page(
    filter: PlatformUserFilter,
    page: number,
    pageSize: number,
    orderBy: PlatformUserOrderBy = PlatformUserOrderBy.CREATED_AT,
    orderDirection: OrderDirection = OrderDirection.DESC,
  ): Promise<{ rows: PlatformUserRow[]; totalItems: number }> {
    const where = filter.segment
      ? Prisma.sql`${filterSql(filter)} AND ${SEGMENT_SQL} = ${filter.segment}`
      : filterSql(filter);
    const direction =
      orderDirection === OrderDirection.ASC
        ? Prisma.sql`ASC`
        : Prisma.sql`DESC`;
    const [rows, [{ count }]] = await Promise.all([
      this.db.$queryRaw<PlatformUserRow[]>`
        SELECT ${COLUMNS} FROM "User" u
        WHERE ${where}
        ORDER BY ${ORDER_COLUMNS[orderBy]} ${direction} NULLS LAST, u."id" ${direction}
        ${paginationSql({ page, pageSize })}`,
      this.db.$queryRaw<{ count: number }[]>`
        SELECT count(*)::int AS "count" FROM "User" u WHERE ${where}`,
    ]);
    return { rows, totalItems: count };
  }

  async find(id: string): Promise<PlatformUserRow | null> {
    const [row] = await this.db.$queryRaw<PlatformUserRow[]>`
      SELECT ${COLUMNS} FROM "User" u WHERE u."id" = ${id}`;
    return row ?? null;
  }

  async count(filter: PlatformUserFilter): Promise<number> {
    const [{ count }] = await this.db.$queryRaw<{ count: number }[]>`
      SELECT count(*)::int AS "count" FROM "User" u WHERE ${filterSql(filter)}`;
    return count;
  }

  async firstCreatedAt(filter: PlatformUserFilter): Promise<Date | null> {
    const [{ first }] = await this.db.$queryRaw<{ first: Date | null }[]>`
      SELECT min(u."createdAt") AS "first" FROM "User" u WHERE ${filterSql(filter)}`;
    return first;
  }

  /** Which of these people pass the filter. */
  async among(filter: PlatformUserFilter, ids: string[]): Promise<string[]> {
    const rows = await this.db.$queryRaw<{ id: string }[]>`
      SELECT u."id" FROM "User" u
      WHERE u."id" = ANY(${ids}::text[]) AND ${filterSql(filter)}`;
    return rows.map(({ id }) => id);
  }

  countByOrigin(filter: PlatformUserFilter): Promise<KeyCount[]> {
    return this.countBy(SIGN_UP_ORIGIN_SQL, filter);
  }

  countByMethod(filter: PlatformUserFilter): Promise<KeyCount[]> {
    return this.countBy(SIGN_UP_METHOD_SQL, filter);
  }

  private countBy(
    key: Prisma.Sql,
    filter: PlatformUserFilter,
  ): Promise<KeyCount[]> {
    return this.db.$queryRaw<KeyCount[]>`
      SELECT ${key} AS "key", count(*)::int AS "count"
      FROM "User" u WHERE ${filterSql(filter)} GROUP BY 1`;
  }

  /** The tiles count everyone except administrators, the tab numbers follow the filters of the list. */
  async summary(
    filter: PlatformUserFilter,
    now = new Date(),
  ): Promise<PlatformUserSummary> {
    const [summary] = await this.db.$queryRaw<PlatformUserSummary[]>`
      WITH people AS (
        SELECT u."createdAt", u."lastSeenAt", u."role" <> 'ADMIN' AS "counted", ${SEGMENT_SQL} AS "segment",
          (${filterSql(filter)}) AS "matched"
        FROM "User" u
      )
      SELECT
        count(*) FILTER (WHERE "counted")::int AS "total",
        count(*) FILTER (WHERE "counted" AND "createdAt" >= ${new Date(now.getTime() - 30 * DAY_MS)})::int AS "new30Days",
        count(*) FILTER (WHERE "counted" AND "lastSeenAt" >= ${new Date(now.getTime() - 7 * DAY_MS)})::int AS "seen7Days",
        count(*) FILTER (WHERE "counted" AND "segment" = 'NONE')::int AS "withoutBusiness",
        count(*) FILTER (WHERE "matched")::int AS "all",
        count(*) FILTER (WHERE "matched" AND "segment" = 'OWNER')::int AS "owners",
        count(*) FILTER (WHERE "matched" AND "segment" = 'STAFF')::int AS "staff",
        count(*) FILTER (WHERE "matched" AND "segment" = 'NONE')::int AS "none"
      FROM people`;
    return summary;
  }
}
