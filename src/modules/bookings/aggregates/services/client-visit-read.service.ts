import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { bookingItemKindSql } from '../rules/booking-item-kind.sql.js';
import { activeLocationSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ClientBookingTouch } from '../../interfaces/client-booking-touch.interface.js';
import { LastClientVisit } from '../../interfaces/last-client-visit.interface.js';
import { RepeatVisitOccasion } from '../../interfaces/repeat-visit-occasion.interface.js';
import { VisitItemName } from '../../interfaces/visit-item-name.interface.js';

/** Visits go back at most this far: the longest «Напомнить о повторе» is 365 days. */
const REPEAT_LOOKBACK_DAYS = 366;

const COMPLETED_VISIT = Prisma.sql`b."status"::text = 'COMPLETED' AND b."deletedAt" IS NULL AND b."clientId" IS NOT NULL`;

/**
 * Visits of clients as the mailings module reads them (docs/mailings-plan.md, section 4): a
 * visit is a completed booking, not deleted, at an active location; its day is in the zone of
 * its location. Read only.
 */
@Injectable()
export class ClientVisitReadService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * «Пора повторить» of the location for occasion days from `from` to `to`: visits whose service
   * with the shortest interval (the first one on a tie) comes due on one of those days, and the
   * client has not been on that service since. `staffId` is the first person line of the visit, null
   * when the visit was only on resources.
   */
  async repeatOccasions(
    locationId: string,
    timezone: string,
    from: string,
    to: string,
  ): Promise<RepeatVisitOccasion[]> {
    const since = TimeUtils.zonedDateStart(
      TimeUtils.addDaysStr(from, -REPEAT_LOOKBACK_DAYS),
      timezone,
    );
    return this.db.$queryRaw<RepeatVisitOccasion[]>`
      WITH picked AS (
        SELECT DISTINCT ON (b."id")
          b."id" AS "bookingId",
          b."clientId",
          b."startAt",
          to_char((b."startAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS "visitDay",
          bi."serviceId",
          (
            SELECT pi."staffId" FROM "BookingItem" pi
            WHERE pi."bookingId" = b."id" AND ${bookingItemKindSql('pi', StaffKind.PERSON)}
            ORDER BY pi."sortOrder", pi."id"
            LIMIT 1
          ) AS "staffId",
          s."repeatIntervalDays"::int AS "intervalDays"
        FROM "Booking" b
        JOIN "BookingItem" bi ON bi."bookingId" = b."id"
        JOIN "Service" s ON s."id" = bi."serviceId"
        WHERE b."locationId" = ${locationId}
          AND ${COMPLETED_VISIT}
          AND ${activeLocationSql(Prisma.sql`b."locationId"`)}
          AND b."startAt" >= ${since}::timestamptz AT TIME ZONE 'UTC'
          AND s."repeatIntervalDays" IS NOT NULL
        ORDER BY b."id", s."repeatIntervalDays", bi."sortOrder", bi."id"
      )
      SELECT p."bookingId", p."clientId", p."visitDay", p."serviceId", p."staffId", p."intervalDays"
      FROM picked p
      WHERE p."visitDay"::date + p."intervalDays" BETWEEN ${from}::date AND ${to}::date
        AND NOT EXISTS (
          SELECT 1 FROM "Booking" later
          JOIN "BookingItem" later_item ON later_item."bookingId" = later."id"
          WHERE later."clientId" = p."clientId"
            AND later."status"::text = 'COMPLETED'
            AND later."deletedAt" IS NULL
            AND later."startAt" > p."startAt"
            AND later_item."serviceId" = p."serviceId"
        )
    `;
  }

  /**
   * The last visit of each client in the brand (`brandLocationIds`) that was at the location, if
   * it is at least `minDaysAgo` days before `to`: «Давно не был» picks its occasions from them.
   */
  async lastVisitsAt(
    locationId: string,
    brandLocationIds: readonly string[],
    timezone: string,
    to: string,
    minDaysAgo: number,
  ): Promise<LastClientVisit[]> {
    if (!brandLocationIds.length) return [];
    return this.db.$queryRaw<LastClientVisit[]>`
      WITH last AS (
        SELECT DISTINCT ON (b."clientId") b."id", b."clientId", b."locationId", b."startAt"
        FROM "Booking" b
        WHERE b."locationId" IN (${Prisma.join([...brandLocationIds])})
          AND ${COMPLETED_VISIT}
          AND ${activeLocationSql(Prisma.sql`b."locationId"`)}
        ORDER BY b."clientId", b."startAt" DESC, b."id" DESC
      ), here AS (
        SELECT l.*, to_char((l."startAt" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}, 'YYYY-MM-DD') AS "visitDay"
        FROM last l
        WHERE l."locationId" = ${locationId}
      )
      SELECT
        h."id" AS "bookingId",
        h."clientId",
        h."visitDay",
        (
          SELECT MIN(s."repeatIntervalDays")::int
          FROM "BookingItem" bi JOIN "Service" s ON s."id" = bi."serviceId"
          WHERE bi."bookingId" = h."id"
        ) AS "shortestIntervalDays"
      FROM here h
      WHERE h."visitDay"::date + ${minDaysAgo}::int <= ${to}::date
    `;
  }

  /** The services of the visits in their order, with the titles and staff names fixed on them. */
  async visitItems(
    bookingIds: readonly string[],
  ): Promise<Map<string, VisitItemName[]>> {
    if (!bookingIds.length) return new Map();
    const rows = await this.db.bookingItem.findMany({
      where: { bookingId: { in: [...bookingIds] } },
      select: {
        bookingId: true,
        serviceId: true,
        serviceTitle: true,
        staffId: true,
        staffName: true,
        staffKind: true,
      },
      orderBy: [{ bookingId: 'asc' }, { sortOrder: 'asc' }, { id: 'asc' }],
    });
    const result = new Map<string, VisitItemName[]>();
    for (const { bookingId, ...item } of rows)
      result.set(bookingId, [...(result.get(bookingId) ?? []), item]);
    return result;
  }

  /** The last visit of each client in the brand (`brandLocationIds`), by client id. */
  async lastVisitIds(
    clientIds: readonly string[],
    brandLocationIds: readonly string[],
  ): Promise<Map<string, string>> {
    if (!clientIds.length || !brandLocationIds.length) return new Map();
    const rows = await this.db.$queryRaw<{ clientId: string; id: string }[]>`
      SELECT DISTINCT ON (b."clientId") b."clientId", b."id"
      FROM "Booking" b
      WHERE b."clientId" = ANY(${[...clientIds]}::text[])
        AND b."locationId" IN (${Prisma.join([...brandLocationIds])})
        AND ${COMPLETED_VISIT}
      ORDER BY b."clientId", b."startAt" DESC, b."id" DESC
    `;
    return new Map(rows.map((row) => [row.clientId, row.id]));
  }

  /** The shortest «Повторять» term among the services of the last visit in the brand; null: none of them has it. */
  async repeatTerms(
    clientIds: readonly string[],
    brandLocationIds: readonly string[],
  ): Promise<Map<string, number | null>> {
    const last = await this.lastVisitIds(clientIds, brandLocationIds);
    if (!last.size) return new Map();
    const rows = await this.db.$queryRaw<{ bookingId: string; days: number }[]>`
      SELECT bi."bookingId", MIN(s."repeatIntervalDays")::int AS "days"
      FROM "BookingItem" bi JOIN "Service" s ON s."id" = bi."serviceId"
      WHERE bi."bookingId" = ANY(${[...last.values()]}::text[])
        AND s."repeatIntervalDays" IS NOT NULL
      GROUP BY bi."bookingId"
    `;
    const days = new Map(rows.map((row) => [row.bookingId, row.days]));
    return new Map(
      [...last].map(([clientId, id]) => [clientId, days.get(id) ?? null]),
    );
  }

  /** Clients with a completed visit at these locations served by one of the people (resources are not staff). */
  async clientsServedBy(
    locationIds: readonly string[],
    staffIds: readonly string[],
  ): Promise<Set<string>> {
    return this.visitedWith(
      locationIds,
      Prisma.sql`bi."staffId"`,
      staffIds,
      bookingItemKindSql('bi', StaffKind.PERSON),
    );
  }

  /** Clients with a completed visit at these locations with one of the services. */
  async clientsWithServices(
    locationIds: readonly string[],
    serviceIds: readonly string[],
  ): Promise<Set<string>> {
    return this.visitedWith(
      locationIds,
      Prisma.sql`bi."serviceId"`,
      serviceIds,
      Prisma.sql`TRUE`,
    );
  }

  /** Clients with a PENDING or CONFIRMED booking at these locations starting after `now`. */
  async clientsWithFutureBooking(
    locationIds: readonly string[],
    now: Date,
  ): Promise<Set<string>> {
    if (!locationIds.length) return new Set();
    const rows = await this.db.booking.findMany({
      where: this.futureWhere(locationIds, now),
      select: { clientId: true },
      distinct: ['clientId'],
    });
    return new Set(rows.map((row) => row.clientId!));
  }

  /** The client has a PENDING or CONFIRMED booking at these locations starting after `now`. */
  async hasFutureBooking(
    clientId: string,
    locationIds: readonly string[],
    now: Date,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<boolean> {
    if (!locationIds.length) return false;
    const row = await tx.booking.findFirst({
      where: { ...this.futureWhere(locationIds, now), clientId },
      select: { id: true },
    });
    return row !== null;
  }

  /**
   * Bookings of the clients created after `from` up to `to` inclusive, not deleted, with the
   * revenue of the completed ones (the same sum as the analytics revenue).
   */
  async bookingsCreated(
    clientIds: readonly string[],
    from: Date,
    to: Date,
  ): Promise<ClientBookingTouch[]> {
    if (!clientIds.length) return [];
    return this.db.$queryRaw<ClientBookingTouch[]>`
      SELECT
        b."id", b."clientId", b."locationId", b."createdAt", b."startAt",
        b."status"::text AS "status",
        CASE WHEN b."status"::text = 'COMPLETED' THEN (
          SELECT COALESCE(SUM(COALESCE(i."customPrice", i."chargedPrice")), 0)
          FROM "BookingItem" i WHERE i."bookingId" = b."id"
        ) END AS "revenue"
      FROM "Booking" b
      WHERE b."clientId" = ANY(${[...clientIds]}::text[])
        AND b."deletedAt" IS NULL
        AND b."createdAt" > ${from}::timestamptz AT TIME ZONE 'UTC'
        AND b."createdAt" <= ${to}::timestamptz AT TIME ZONE 'UTC'
    `;
  }

  private futureWhere(
    locationIds: readonly string[],
    now: Date,
  ): Prisma.BookingWhereInput {
    return {
      locationId: { in: [...locationIds] },
      clientId: { not: null },
      deletedAt: null,
      status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
      startAt: { gt: now },
    };
  }

  private async visitedWith(
    locationIds: readonly string[],
    column: Prisma.Sql,
    ids: readonly string[],
    lineCondition: Prisma.Sql,
  ): Promise<Set<string>> {
    if (!locationIds.length || !ids.length) return new Set();
    const rows = await this.db.$queryRaw<{ clientId: string }[]>`
      SELECT DISTINCT b."clientId"
      FROM "Booking" b
      JOIN "BookingItem" bi ON bi."bookingId" = b."id"
      WHERE b."locationId" IN (${Prisma.join([...locationIds])})
        AND ${COMPLETED_VISIT}
        AND ${column} IN (${Prisma.join([...ids])})
        AND ${lineCondition}
    `;
    return new Set(rows.map((row) => row.clientId));
  }
}
