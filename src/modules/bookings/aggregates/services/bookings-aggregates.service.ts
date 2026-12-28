import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { activeLocationSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { AggregateRange } from '../../interfaces/aggregate-range.interface.js';
import { AggregateSeriesRange } from '../../interfaces/aggregate-series-range.interface.js';
import { AggregateSnapshot } from '../../interfaces/aggregate-snapshot.interface.js';
import { HeatmapCell } from '../../interfaces/heatmap-cell.interface.js';
import { SeriesRow } from '../../interfaces/series-row.interface.js';
import { ServiceCount } from '../../interfaces/service-count.interface.js';
import { ChannelCount } from '../../interfaces/channel-count.interface.js';
import { StaffCount } from '../../interfaces/staff-count.interface.js';
import { IdleService } from '../../interfaces/idle-service.interface.js';
import { ServiceSalesRow } from '../../interfaces/service-sales-row.interface.js';
import { StaffServiceRevenue } from '../../interfaces/staff-service-revenue.interface.js';
import { StaffVisitPerformance } from '../../interfaces/staff-visit-performance.interface.js';
import { TrafficSourceTotals } from '../../interfaces/traffic-source-totals.interface.js';
import { TrafficSourceTotalsRow } from '../../interfaces/traffic-source-totals-row.interface.js';
import { TrafficSource } from '../../../booking-traffic/enums/traffic-source.enum.js';
import {
  bookingWhereInput,
  bucketExpr,
  itemScopeClause,
  itemTotalsJoin,
  whereClause,
} from '../rules/booking-aggregate-sql.js';
import { bookingItemKindSql } from '../rules/booking-item-kind.sql.js';
import { priorCompletedVisitWithStaffSql } from '../rules/staff-performance.rules.js';

@Injectable()
export class BookingsAggregatesService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Created bookings of pages and widgets by channel and the location they were made at, at every
   * active location: a network channel counts across its locations.
   */
  async countCreatedByChannelLocations(pageIds: string[], widgetIds: string[]) {
    if (!pageIds.length && !widgetIds.length) return [];
    return this.db.booking.groupBy({
      by: ['bookingPageId', 'bookingWidgetId', 'locationId'],
      where: {
        location: ACTIVE_LOCATION_WHERE,
        OR: [
          { bookingPageId: { in: pageIds } },
          { bookingWidgetId: { in: widgetIds } },
        ],
      },
      _count: { _all: true },
    });
  }

  /** Bookings clients of a business have made in its Telegram bot since then, whatever became of them. */
  countCreatedInBot(brandId: string, since: Date): Promise<number> {
    return this.db.booking.count({
      where: {
        deletedAt: null,
        createdAt: { gte: since },
        clientBot: { brandId },
        location: ACTIVE_LOCATION_WHERE,
      },
    });
  }

  /**
   * Returns count and revenue grouped by BookingStatus for the given range in a single query.
   * The caller filters/sums the relevant statuses; this avoids issuing separate count/revenue
   * queries per status.
   */
  async snapshot(range: AggregateRange): Promise<AggregateSnapshot> {
    const rows = await this.db.$queryRaw<
      Array<{
        status: BookingStatus;
        count: bigint;
        revenue: string;
        duration: bigint;
      }>
    >(
      Prisma.sql`
        SELECT b."status" AS status,
               COUNT(*)::bigint AS count,
               COALESCE(SUM(item_totals.revenue), 0)::text AS revenue,
               COALESCE(SUM(item_totals.duration), 0)::bigint AS duration
        FROM "Booking" b
        ${itemTotalsJoin(range)}
        WHERE ${whereClause(range)}
        GROUP BY b."status"
      `,
    );
    const byStatus = new Map<
      BookingStatus,
      { count: number; revenue: Prisma.Decimal; duration: number }
    >();
    let totalCount = 0;
    let totalRevenue = MoneyUtils.decimal(0);
    let totalDuration = 0;
    for (const r of rows) {
      const count = Number(r.count);
      const revenue = MoneyUtils.decimal(r.revenue);
      const duration = Number(r.duration);
      byStatus.set(r.status, { count, revenue, duration });
      totalCount += count;
      totalRevenue = totalRevenue.plus(revenue);
      totalDuration += duration;
    }
    return { byStatus, totalCount, totalRevenue, totalDuration };
  }

  async countByService(
    range: AggregateRange,
    statuses?: BookingStatus[],
  ): Promise<ServiceCount[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        serviceId: string;
        serviceTitle: string;
        count: bigint;
        revenue: string;
        duration: bigint;
      }>
    >(
      Prisma.sql`
        SELECT bi."serviceId" AS "serviceId",
               MAX(bi."serviceTitle") AS "serviceTitle",
               COUNT(*)::bigint AS count,
               COALESCE(SUM(COALESCE(bi."customPrice", bi."chargedPrice")), 0)::text AS revenue,
               COALESCE(SUM(bi."serviceDuration"), 0)::bigint AS duration
        FROM "Booking" b
        JOIN "BookingItem" bi ON bi."bookingId" = b."id"
        WHERE ${whereClause(range, statuses)}
          AND ${itemScopeClause(range, 'bi')}
        GROUP BY bi."serviceId"
      `,
    );
    return rows.map((r) => ({
      serviceId: r.serviceId,
      serviceTitle: r.serviceTitle,
      count: Number(r.count),
      revenue: MoneyUtils.decimal(r.revenue),
      duration: Number(r.duration),
    }));
  }

  async countByChannel(
    range: AggregateRange,
    statuses?: BookingStatus[],
  ): Promise<ChannelCount[]> {
    const grouped = await this.db.booking.groupBy({
      by: ['channel'],
      where: bookingWhereInput(range, statuses),
      _count: { _all: true },
    });
    return grouped.map((g) => ({ channel: g.channel, count: g._count._all }));
  }

  /**
   * Bookings created in [from, to) by traffic source, by source and lowercase detail, and in
   * total, in one GROUPING SETS query. Anchored on createdAt: a booking counts when it was made,
   * whatever its visit date. New clients are bookings that acquired their client. Revenue is of
   * completed visits, scoped to the staff or catalog item filter like other booking aggregates.
   */
  async trafficSourceTotals(
    range: AggregateRange,
  ): Promise<TrafficSourceTotals> {
    const rows = await this.db.$queryRaw<
      Array<{
        source: TrafficSource | null;
        detail: string | null;
        sourceGrouped: number;
        detailGrouped: number;
        bookings: bigint;
        channelBookings: bigint;
        newClients: bigint;
        completedVisits: bigint;
        completedRevenue: string;
      }>
    >(
      Prisma.sql`
        SELECT b."trafficSource"::text AS source,
               LOWER(b."trafficSourceDetail") AS detail,
               GROUPING(b."trafficSource")::int AS "sourceGrouped",
               GROUPING(LOWER(b."trafficSourceDetail"))::int AS "detailGrouped",
               COUNT(*)::bigint AS bookings,
               COUNT(*) FILTER (
                 WHERE b."bookingPageId" IS NOT NULL OR b."bookingWidgetId" IS NOT NULL
               )::bigint AS "channelBookings",
               COUNT(c."id")::bigint AS "newClients",
               COUNT(*) FILTER (WHERE b."status"::text = ${BookingStatus.COMPLETED})::bigint AS "completedVisits",
               COALESCE(
                 SUM(item_totals.revenue) FILTER (WHERE b."status"::text = ${BookingStatus.COMPLETED}),
                 0
               )::text AS "completedRevenue"
        FROM "Booking" b
        LEFT JOIN "Client" c ON c."acquisitionBookingId" = b."id"
        ${itemTotalsJoin(range)}
        WHERE ${whereClause(range, undefined, 'createdAt')}
        GROUP BY GROUPING SETS (
          (b."trafficSource"),
          (b."trafficSource", LOWER(b."trafficSourceDetail")),
          ()
        )
      `,
    );
    const toRow = (row: (typeof rows)[number]): TrafficSourceTotalsRow => ({
      source: row.sourceGrouped ? null : row.source,
      detail: row.detailGrouped ? null : row.detail,
      bookings: Number(row.bookings),
      channelBookings: Number(row.channelBookings),
      newClients: Number(row.newClients),
      completedVisits: Number(row.completedVisits),
      completedRevenue: MoneyUtils.decimal(row.completedRevenue),
    });
    // The empty grouping set always yields the total row, even without bookings.
    const totalRow = rows.find((row) => row.sourceGrouped)!;
    return {
      sources: rows
        .filter((row) => !row.sourceGrouped && row.detailGrouped)
        .map(toRow),
      details: rows
        .filter((row) => !row.detailGrouped && row.detail !== null)
        .map(toRow),
      total: toRow(totalRow),
    };
  }

  /**
   * Counts bookings grouped by ISO weekday (1=Mon..7=Sun) and hour of day (0..23) in the
   * business timezone. Zero-cell rows are omitted; callers fill the full 7x24 grid themselves.
   */
  async heatmapByWeekdayHour(
    range: AggregateRange,
    timezone: string,
  ): Promise<HeatmapCell[]> {
    const localExpr = Prisma.sql`((b."startAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})`;
    const rows = await this.db.$queryRaw<
      Array<{ weekday: number; hour: number; count: bigint }>
    >(
      Prisma.sql`
        SELECT EXTRACT(ISODOW FROM ${localExpr})::int AS weekday,
               EXTRACT(HOUR FROM ${localExpr})::int AS hour,
               COUNT(*)::bigint AS count
        FROM "Booking" b
        WHERE ${whereClause(range)}
        GROUP BY weekday, hour
      `,
    );
    return rows.map((r) => ({
      weekday: Number(r.weekday),
      hour: Number(r.hour),
      count: Number(r.count),
    }));
  }

  /**
   * Bookings grouped by master (person lines only) with count, revenue and the denormalized display name from the
   * booking item. That reflects the staff name at the time of the booking, which is what an
   * analytics widget should show for a historical period.
   */
  async countByStaff(
    range: AggregateRange,
    statuses?: BookingStatus[],
  ): Promise<StaffCount[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        staffId: string;
        staffName: string;
        count: bigint;
        revenue: string;
      }>
    >(
      Prisma.sql`
        SELECT bi."staffId" AS "staffId",
               MAX(bi."staffName") AS "staffName",
               COUNT(*)::bigint AS count,
               COALESCE(SUM(COALESCE(bi."customPrice", bi."chargedPrice")), 0)::text AS revenue
        FROM "Booking" b
        JOIN "BookingItem" bi ON bi."bookingId" = b."id"
        WHERE ${whereClause(range, statuses)}
          AND ${itemScopeClause(range, 'bi')}
          AND ${bookingItemKindSql('bi', StaffKind.PERSON)}
        GROUP BY bi."staffId"
      `,
    );
    return rows.map((r) => ({
      staffId: r.staffId,
      staffName: r.staffName,
      count: Number(r.count),
      revenue: MoneyUtils.decimal(r.revenue),
    }));
  }

  /** Completed visits: the revenue of every service of every master, for the report to pick the top ones. */
  async serviceRevenueByStaff(
    range: AggregateRange,
  ): Promise<StaffServiceRevenue[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        staffId: string;
        serviceId: string;
        serviceTitle: string;
        revenue: string;
      }>
    >(
      Prisma.sql`
        SELECT bi."staffId" AS "staffId",
               bi."serviceId" AS "serviceId",
               MAX(bi."serviceTitle") AS "serviceTitle",
               COALESCE(SUM(COALESCE(bi."customPrice", bi."chargedPrice")), 0)::text AS revenue
        FROM "Booking" b
        JOIN "BookingItem" bi ON bi."bookingId" = b."id"
        WHERE ${whereClause(range, [BookingStatus.COMPLETED])}
          AND ${itemScopeClause(range, 'bi')}
          AND ${bookingItemKindSql('bi', StaffKind.PERSON)}
        GROUP BY bi."staffId", bi."serviceId"
      `,
    );
    return rows.map((row) => ({
      staffId: row.staffId,
      serviceId: row.serviceId,
      serviceTitle: row.serviceTitle,
      revenue: MoneyUtils.decimal(row.revenue),
    }));
  }

  /** Completed visits: every service with its category, count, revenue and discounted items. */
  async serviceSales(range: AggregateRange): Promise<ServiceSalesRow[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        serviceId: string;
        title: string;
        categoryId: string | null;
        categoryName: string | null;
        count: bigint;
        revenue: string;
        discounted: bigint;
      }>
    >(
      Prisma.sql`
        SELECT bi."serviceId" AS "serviceId",
               MAX(bi."serviceTitle") AS title,
               s."categoryId" AS "categoryId",
               MAX(c."name") AS "categoryName",
               COUNT(*)::bigint AS count,
               COALESCE(SUM(COALESCE(bi."customPrice", bi."chargedPrice")), 0)::text AS revenue,
               COUNT(*) FILTER (
                 WHERE bi."discountTotal" > 0
                    OR (bi."customPrice" IS NOT NULL AND bi."customPrice" < bi."listPrice")
               )::bigint AS discounted
        FROM "Booking" b
        JOIN "BookingItem" bi ON bi."bookingId" = b."id"
        JOIN "Service" s ON s."id" = bi."serviceId"
        LEFT JOIN "ServiceCategory" c ON c."id" = s."categoryId"
        WHERE ${whereClause(range, [BookingStatus.COMPLETED])}
          AND ${itemScopeClause(range, 'bi')}
        GROUP BY bi."serviceId", s."categoryId"
      `,
    );
    return rows.map((row) => ({
      serviceId: row.serviceId,
      title: row.title,
      categoryId: row.categoryId,
      categoryName: row.categoryName,
      count: Number(row.count),
      revenue: MoneyUtils.decimal(row.revenue),
      discounted: Number(row.discounted),
    }));
  }

  /** Active services of the location that nobody booked in the range (cancelled bookings do not count). */
  async idleServices(
    locationId: string,
    range: { from: Date; to: Date },
  ): Promise<IdleService[]> {
    const rows = await this.db.$queryRaw<Array<{ id: string; title: string }>>(
      Prisma.sql`
        SELECT s."id", s."title"
        FROM "Service" s
        WHERE s."locationId" = ${locationId}
          AND s."status"::text = 'ACTIVE'
          AND NOT EXISTS (
            SELECT 1
            FROM "BookingItem" bi
            JOIN "Booking" b ON b."id" = bi."bookingId"
            WHERE bi."serviceId" = s."id"
              AND b."deletedAt" IS NULL
              AND b."status"::text <> ${BookingStatus.CANCELLED}
              AND b."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
              AND b."startAt" <  ${range.to}::timestamptz AT TIME ZONE 'UTC'
          )
        ORDER BY s."title" ASC
      `,
    );
    return rows.map((row) => ({ serviceId: row.id, title: row.title }));
  }

  /**
   * Completed visits by staff member: visits with a service of the member, their clients,
   * repeat clients (`staff-performance.rules.ts`) and the prices of the member's own services.
   * `staffIds` narrows the members; without it every member with a visit in the range.
   */
  async staffPerformance(
    range: AggregateRange,
    staffIds?: string[],
  ): Promise<StaffVisitPerformance[]> {
    if (staffIds?.length === 0) return [];
    const staffFilter = staffIds
      ? Prisma.sql`AND bi."staffId" IN (${Prisma.join(staffIds)})`
      : Prisma.empty;
    const rows = await this.db.$queryRaw<
      Array<{
        staffId: string;
        visits: bigint;
        clients: bigint;
        repeatClients: bigint;
        revenue: string;
      }>
    >(
      Prisma.sql`
        WITH visit_items AS (
          SELECT bi."staffId", b."id" AS "bookingId", b."clientId",
                 COALESCE(bi."customPrice", bi."chargedPrice") AS price
          FROM "Booking" b
          JOIN "BookingItem" bi ON bi."bookingId" = b."id"
          WHERE ${whereClause(range, [BookingStatus.COMPLETED])}
            AND ${bookingItemKindSql('bi', StaffKind.PERSON)}
            ${staffFilter}
        )
        SELECT v."staffId" AS "staffId",
               COUNT(DISTINCT v."bookingId")::bigint AS visits,
               COUNT(DISTINCT v."clientId")::bigint AS clients,
               COUNT(DISTINCT v."clientId") FILTER (
                 WHERE ${priorCompletedVisitWithStaffSql(
                   range.from,
                   Prisma.sql`v."staffId"`,
                   Prisma.sql`v."clientId"`,
                 )}
               )::bigint AS "repeatClients",
               COALESCE(SUM(v.price), 0)::text AS revenue
        FROM visit_items v
        GROUP BY v."staffId"
      `,
    );
    return rows.map((r) => ({
      staffId: r.staffId,
      visits: Number(r.visits),
      clients: Number(r.clients),
      repeatClients: Number(r.repeatClients),
      revenue: MoneyUtils.decimal(r.revenue),
    }));
  }

  async series(
    range: AggregateSeriesRange,
    includeStatus: boolean,
  ): Promise<SeriesRow[]> {
    const filters = whereClause(range, range.statuses);
    const bucket = bucketExpr(range.granularity, range.timezone);

    if (includeStatus) {
      const rows = await this.db.$queryRaw<
        Array<{
          bucket: Date;
          status: BookingStatus;
          count: bigint;
          revenue: string;
          duration: bigint;
        }>
      >(
        Prisma.sql`
          SELECT ${bucket} AS bucket,
                 b."status" AS status,
                 COUNT(*)::bigint AS count,
                 COALESCE(SUM(item_totals.revenue), 0)::text AS revenue,
                 COALESCE(SUM(item_totals.duration), 0)::bigint AS duration
          FROM "Booking" b
          ${itemTotalsJoin(range)}
          WHERE ${filters}
          GROUP BY bucket, b."status"
          ORDER BY bucket ASC
        `,
      );
      return rows.map((r) => ({
        bucket: r.bucket,
        status: r.status,
        count: Number(r.count),
        revenue: MoneyUtils.decimal(r.revenue),
        duration: Number(r.duration),
      }));
    }

    const rows = await this.db.$queryRaw<
      Array<{ bucket: Date; count: bigint; revenue: string; duration: bigint }>
    >(
      Prisma.sql`
        SELECT ${bucket} AS bucket,
               COUNT(*)::bigint AS count,
               COALESCE(SUM(item_totals.revenue), 0)::text AS revenue,
               COALESCE(SUM(item_totals.duration), 0)::bigint AS duration
        FROM "Booking" b
        ${itemTotalsJoin(range)}
        WHERE ${filters}
        GROUP BY bucket
        ORDER BY bucket ASC
      `,
    );
    return rows.map((r) => ({
      bucket: r.bucket,
      status: null,
      count: Number(r.count),
      revenue: MoneyUtils.decimal(r.revenue),
      duration: Number(r.duration),
    }));
  }

  /** Completed visit in `range` whose id equals `bookingId`. Embedded in the order scan. */
  completedBookingExists(
    range: AggregateRange,
    bookingId: Prisma.Sql,
  ): Prisma.Sql {
    return Prisma.sql`EXISTS (
      SELECT 1 FROM "Booking" b
      WHERE b."id" = ${bookingId}
        AND ${whereClause(range, [BookingStatus.COMPLETED])}
    )`;
  }

  /**
   * Closed visits of one location that started in the range: COMPLETED, NO_SHOW or
   * CANCELLED, and deleted bookings of any status. Columns: `bookingId`, `status`, `startAt`,
   * `clientName`, `staffNames` (by service order) and `servicesDue` (services to be paid,
   * as in the visit payment rules). Embedded in the finance summary of Orders.
   */
  closedVisitsSql(range: {
    locationId: string;
    from: Date;
    to: Date;
  }): Prisma.Sql {
    const dueStatuses = Prisma.join(
      [
        BookingStatus.PENDING,
        BookingStatus.CONFIRMED,
        BookingStatus.COMPLETED,
      ].map((status) => Prisma.sql`${status}`),
    );
    const closedStatuses = Prisma.join(
      [
        BookingStatus.COMPLETED,
        BookingStatus.NO_SHOW,
        BookingStatus.CANCELLED,
      ].map((status) => Prisma.sql`${status}`),
    );
    return Prisma.sql`
      SELECT b."id" AS "bookingId",
             b."status"::text AS "status",
             b."startAt" AS "startAt",
             TRIM(b."clientFirstName" || ' ' || b."clientLastName") AS "clientName",
             ARRAY(
               SELECT staff_name."staffName"
               FROM (
                 SELECT si."staffName", MIN(si."sortOrder") AS position
                 FROM "BookingItem" si
                 WHERE si."bookingId" = b."id"
                 GROUP BY si."staffName"
               ) staff_name
               ORDER BY staff_name.position, staff_name."staffName"
             ) AS "staffNames",
             CASE
               WHEN b."deletedAt" IS NULL AND b."status"::text IN (${dueStatuses})
               THEN COALESCE((
                 SELECT SUM(COALESCE(di."customPrice", di."chargedPrice"))
                 FROM "BookingItem" di
                 WHERE di."bookingId" = b."id"
               ), 0)
               ELSE 0
             END AS "servicesDue"
      FROM "Booking" b
      WHERE b."locationId" = ${range.locationId}
        AND ${activeLocationSql(Prisma.sql`b."locationId"`)}
        AND b."startAt" >= ${range.from}::timestamptz AT TIME ZONE 'UTC'
        AND b."startAt" < ${range.to}::timestamptz AT TIME ZONE 'UTC'
        AND (b."deletedAt" IS NOT NULL OR b."status"::text IN (${closedStatuses}))
    `;
  }

  /**
   * Lost money in [from, to): the sum of prices on cancelled and no-show bookings.
   * Uses customPrice when set, else chargedPrice.
   */
  async lostRevenue(range: AggregateRange): Promise<Prisma.Decimal> {
    const statuses = [BookingStatus.CANCELLED, BookingStatus.NO_SHOW];
    const rows = await this.db.$queryRaw<Array<{ total: string }>>(
      Prisma.sql`
        SELECT COALESCE(SUM(item_totals.revenue), 0)::text AS total
        FROM "Booking" b
        ${itemTotalsJoin(range)}
        WHERE ${whereClause(range, statuses)}
      `,
    );
    return MoneyUtils.decimal(rows[0]?.total);
  }
}
