import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { PaginatedResult } from '../../../shared/interfaces/paginated-result.interface.js';
import { ClientBookingStatsService } from '../../bookings/aggregates/services/client-booking-stats.service.js';
import { ClientActivitySegment } from '../enums/client-activity-segment.enum.js';
import { ClientBirthdayWindow } from '../enums/client-birthday-window.enum.js';
import { ClientListEntry } from '../interfaces/client-list-entry.interface.js';
import { ClientListFilter } from '../interfaces/client-list-filter.interface.js';
import { ClientSegmentCounts } from '../interfaces/client-segment-counts.interface.js';
import {
  birthdayWindowSql,
  clientListAfterSql,
  clientListFromSql,
  clientListOrder,
  clientListOrderBySql,
  clientListWhereSql,
  clientSegmentSql,
} from '../rules/client-list-sql.rules.js';
import { segmentDay } from '../rules/client-segment.rules.js';

interface ClientListRow {
  id: string;
  segment: ClientActivitySegment;
  sortKey: unknown;
  spendTotal: Prisma.Decimal | null;
}

/**
 * The client list over the client activity read model (docs/ux-redesign-plan.md, K2): tabs by
 * segment, sorting by visits, money and birthdays, the masters filter. The booking lookup and
 * the export walk the same query.
 */
@Injectable()
export class ClientListService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: ClientBookingStatsService,
  ) {}

  async page(
    brandId: string,
    filter: ClientListFilter,
    page: number,
    pageSize: number,
  ): Promise<PaginatedResult<ClientListEntry>> {
    const today = segmentDay(filter.today);
    const where = this.where(brandId, filter, today);
    const from = clientListFromSql(filter.currency);
    const [rows, counted] = await Promise.all([
      this.db.$queryRaw<ClientListRow[]>`
        ${this.selectSql(filter, today)}
        ${from}
        WHERE ${where}
        ${clientListOrderBySql(clientListOrder(filter, today), filter.phone)}
        LIMIT ${pageSize}::int OFFSET ${(page - 1) * pageSize}::int
      `,
      this.db.$queryRaw<Array<{ count: bigint }>>`
        SELECT COUNT(*)::bigint AS count ${from} WHERE ${where}
      `,
    ]);
    return {
      items: await this.entries(rows, filter.currency),
      totalItems: Number(counted[0]?.count ?? 0),
    };
  }

  /** Up to `take` clients after `after` in the list order, for the export. */
  async exportPage(
    brandId: string,
    filter: ClientListFilter,
    after: ClientListEntry | null,
    take: number,
  ): Promise<ClientListEntry[]> {
    const today = segmentDay(filter.today);
    const order = clientListOrder(filter, today);
    const where = this.where(brandId, filter, today);
    const rows = await this.db.$queryRaw<ClientListRow[]>`
      ${this.selectSql(filter, today)}
      ${clientListFromSql(filter.currency)}
      WHERE ${where}
        ${after ? Prisma.sql`AND ${clientListAfterSql(order, { id: after.client.id, sortKey: after.sortKey })}` : Prisma.empty}
      ${clientListOrderBySql(order, undefined)}
      LIMIT ${take}::int
    `;
    return this.entries(rows, filter.currency);
  }

  /** Clients of each tab under the same filters, the segment aside, in one query. */
  async segmentCounts(
    brandId: string,
    filter: Omit<ClientListFilter, 'segment' | 'birthdayWindow'>,
  ): Promise<ClientSegmentCounts> {
    const today = segmentDay(filter.today);
    const where = this.where(brandId, filter, today);
    const rows = await this.db.$queryRaw<Array<Record<keyof ClientSegmentCounts, number>>>`
      SELECT COUNT(*)::int AS "all",
             COUNT(*) FILTER (WHERE t.segment = ${ClientActivitySegment.NEW}::text)::int AS "new",
             COUNT(*) FILTER (WHERE t.segment = ${ClientActivitySegment.REGULAR}::text)::int AS "regular",
             COUNT(*) FILTER (WHERE t.segment = ${ClientActivitySegment.ONE_TIME}::text)::int AS "oneTime",
             COUNT(*) FILTER (WHERE t.segment = ${ClientActivitySegment.SLEEPING}::text)::int AS "sleeping",
             COUNT(*) FILTER (WHERE t.segment = ${ClientActivitySegment.GONE}::text)::int AS "gone",
             COUNT(*) FILTER (WHERE t."birthdayWeek")::int AS "birthdaysWeek",
             COUNT(*) FILTER (WHERE t."birthdayMonth")::int AS "birthdaysMonth",
             COUNT(*) FILTER (WHERE t.segment = ${ClientActivitySegment.NO_VISITS}::text)::int AS "noVisits",
             COUNT(*) FILTER (
               WHERE t.segment = ${ClientActivitySegment.NO_VISITS}::text AND t.imported
             )::int AS "importedNoVisits"
      FROM (
        SELECT ${clientSegmentSql(today)} AS segment,
               c."importedAt" IS NOT NULL AS imported,
               COALESCE(${birthdayWindowSql(today, ClientBirthdayWindow.WEEK)}, FALSE) AS "birthdayWeek",
               COALESCE(${birthdayWindowSql(today, ClientBirthdayWindow.MONTH)}, FALSE) AS "birthdayMonth"
        ${clientListFromSql(filter.currency)}
        WHERE ${where}
      ) t
    `;
    const counts = rows[0];
    return {
      all: counts.all,
      new: counts.new,
      regular: counts.regular,
      oneTime: counts.oneTime,
      sleeping: counts.sleeping,
      gone: counts.gone,
      birthdaysWeek: counts.birthdaysWeek,
      birthdaysMonth: counts.birthdaysMonth,
      noVisits: counts.noVisits,
      importedNoVisits: counts.importedNoVisits,
    };
  }

  private selectSql(filter: ClientListFilter, today: string): Prisma.Sql {
    return Prisma.sql`
      SELECT c."id",
             ${clientSegmentSql(today)} AS segment,
             ${clientListOrder(filter, today).key} AS "sortKey",
             s."total" AS "spendTotal"
    `;
  }

  private where(
    brandId: string,
    filter: ClientListFilter,
    today: string,
  ): Prisma.Sql {
    const servedBy = filter.staffIds?.length
      ? this.bookings.clientIdsServedBySql(filter.staffIds)
      : null;
    return clientListWhereSql(brandId, filter, today, servedBy);
  }

  /** The clients of the rows with their read model, in the order of the rows. */
  private async entries(
    rows: readonly ClientListRow[],
    currency: string | undefined,
  ): Promise<ClientListEntry[]> {
    if (rows.length === 0) return [];
    const clients = new Map(
      (
        await this.db.client.findMany({
          where: { id: { in: rows.map((row) => row.id) } },
          include: { activity: true },
        })
      ).map((client) => [client.id, client]),
    );
    return rows.flatMap((row) => {
      const found = clients.get(row.id);
      if (!found) return [];
      const { activity, ...client } = found;
      return [
        {
          client,
          activity,
          spend:
            row.spendTotal === null || !currency
              ? null
              : { clientId: row.id, currency, total: row.spendTotal },
          segment: row.segment,
          sortKey: row.sortKey,
        },
      ];
    });
  }
}
