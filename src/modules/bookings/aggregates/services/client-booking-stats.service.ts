import { Injectable } from '@nestjs/common';
import { CancellationInitiator, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { activeLocationSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { ACTIVE_LOCATION_WHERE } from '../../../../shared/database/fragments/active-business.where.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { bookingItemKindSql } from '../rules/booking-item-kind.sql.js';
import { bookingWithItemsInclude } from '../../constants/booking-with-items.include.js';
import { BookingStatus } from '../../enums/booking-status.enum.js';
import { BookingWithItems } from '../../interfaces/booking-with-items.interface.js';
import { ClientTopRow } from '../../interfaces/client-top-row.interface.js';
import { ClientVisitCounts } from '../../interfaces/client-visit-counts.interface.js';
import { ClientVisitRow } from '../../interfaces/client-visit-row.interface.js';
import { ACTIVE_BOOKING_STATUSES } from '../../rules/booking-cron.rules.js';
import { ClientActivitySnapshot } from '../../interfaces/client-activity-snapshot.interface.js';
import { LocationService } from '../../../location/services/location.service.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';

/**
 * Bookings of one client across all active locations, for the client card. Visits are
 * completed bookings that are not deleted; everything is per location, the caller composes
 * brand totals.
 */
@Injectable()
export class ClientBookingStatsService {
  constructor(
    private readonly db: DatabaseService,
    private readonly locations: LocationService,
  ) {}

  /** Current activity facts of one client, read in the caller's transaction. */
  async activitySnapshot(
    clientId: string,
    now: Date,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<ClientActivitySnapshot> {
    const completed: Prisma.BookingWhereInput = {
      clientId,
      status: BookingStatus.COMPLETED,
      deletedAt: null,
      location: ACTIVE_LOCATION_WHERE,
    };
    const [totals, last, lastPersonLine, favouriteStaffId, nextBooking] = await Promise.all([
      tx.booking.aggregate({
        where: completed,
        _count: { _all: true },
        _min: { startAt: true },
        _max: { startAt: true },
      }),
      tx.booking.findFirst({
        where: completed,
        orderBy: [{ startAt: 'desc' }, { id: 'desc' }],
        select: {
          startAt: true,
          locationId: true,
        },
      }),
      // Own query over lines: a visit only on a resource must not blank the last master.
      tx.bookingItem.findFirst({
        where: { staffKind: StaffKind.PERSON, booking: completed },
        orderBy: [
          { booking: { startAt: 'desc' } },
          { booking: { id: 'desc' } },
          { sortOrder: 'asc' },
        ],
        select: { staffId: true, staffName: true },
      }),
      this.favouriteStaff(clientId, tx),
      tx.booking.findFirst({
        where: {
          clientId,
          deletedAt: null,
          location: ACTIVE_LOCATION_WHERE,
          status: { in: [BookingStatus.PENDING, BookingStatus.CONFIRMED] },
          startAt: { gt: now },
        },
        orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
        select: { id: true, locationId: true, startAt: true },
      }),
    ]);
    const timezone = last
      ? (await this.locations.getLocale(last.locationId, tx)).timezone
      : null;
    const day = (at: Date | null) =>
      at && timezone ? TimeUtils.zonedDateStr(at, timezone) : null;

    return {
      visitsCount: totals._count._all,
      firstVisitAt: totals._min.startAt,
      lastVisitAt: totals._max.startAt,
      firstVisitDay: day(totals._min.startAt),
      lastVisitDay: day(totals._max.startAt),
      lastVisitLocationId: last?.locationId ?? null,
      lastStaffId: lastPersonLine?.staffId ?? null,
      lastStaffName: lastPersonLine?.staffName ?? null,
      favouriteStaffId,
      nextBookingAt: nextBooking?.startAt ?? null,
      nextBookingId: nextBooking?.id ?? null,
      nextBookingLocationId: nextBooking?.locationId ?? null,
    };
  }

  /**
   * Clients with a completed visit to any of the masters, for the client list filter.
   * Column: `clientId`.
   */
  clientIdsServedBySql(staffIds: readonly string[]): Prisma.Sql {
    if (staffIds.length === 0)
      return Prisma.sql`SELECT NULL::text AS "clientId" WHERE FALSE`;
    return Prisma.sql`
      SELECT b."clientId" AS "clientId"
      FROM "Booking" b
      JOIN "BookingItem" bi ON bi."bookingId" = b."id"
      WHERE bi."staffId" IN (${Prisma.join(staffIds.map((id) => Prisma.sql`${id}`))})
        AND ${bookingItemKindSql('bi', StaffKind.PERSON)}
        AND b."clientId" IS NOT NULL
        AND b."status"::text = ${BookingStatus.COMPLETED}
        AND b."deletedAt" IS NULL
        AND ${activeLocationSql(Prisma.sql`b."locationId"`)}
    `;
  }

  /**
   * Clients with any booking in the locations, or with one that is not cancelled to the staff members.
   * Column: `clientId`.
   */
  clientIdsBookedSql(
    locationIds: readonly string[],
    staffIds: readonly string[],
  ): Prisma.Sql {
    if (locationIds.length === 0 && staffIds.length === 0)
      return Prisma.sql`SELECT NULL::text AS "clientId" WHERE FALSE`;
    const conditions: Prisma.Sql[] = [];
    if (locationIds.length)
      conditions.push(
        Prisma.sql`b."locationId" IN (${Prisma.join([...locationIds])})`,
      );
    if (staffIds.length)
      conditions.push(Prisma.sql`(
        b."status"::text <> ${BookingStatus.CANCELLED}
        AND EXISTS (
          SELECT 1 FROM "BookingItem" bi
          WHERE bi."bookingId" = b."id" AND bi."staffId" IN (${Prisma.join([...staffIds])})
        )
      )`);
    return Prisma.sql`
      SELECT b."clientId" AS "clientId"
      FROM "Booking" b
      WHERE (${Prisma.join(conditions, ' OR ')})
        AND b."clientId" IS NOT NULL
        AND b."deletedAt" IS NULL
        AND ${activeLocationSql(Prisma.sql`b."locationId"`)}
    `;
  }

  /** Clients who come to the locations between the moments, cancelled bookings aside. Column: `clientId`. */
  clientIdsComingSql(
    locationIds: readonly string[],
    from: Date,
    to: Date,
  ): Prisma.Sql {
    if (locationIds.length === 0)
      return Prisma.sql`SELECT NULL::text AS "clientId" WHERE FALSE`;
    return Prisma.sql`
      SELECT b."clientId" AS "clientId"
      FROM "Booking" b
      WHERE b."locationId" IN (${Prisma.join([...locationIds])})
        AND b."startAt" >= ${from}::timestamptz AT TIME ZONE 'UTC'
        AND b."startAt" < ${to}::timestamptz AT TIME ZONE 'UTC'
        AND b."status"::text <> ${BookingStatus.CANCELLED}
        AND b."clientId" IS NOT NULL
        AND b."deletedAt" IS NULL
    `;
  }

  private async favouriteStaff(
    clientId: string,
    tx: Prisma.TransactionClient,
  ): Promise<string | null> {
    const rows = await tx.$queryRaw<Array<{ staffId: string }>>(Prisma.sql`
      SELECT bi."staffId" AS "staffId"
      FROM "Booking" b
      JOIN "BookingItem" bi ON bi."bookingId" = b."id"
      WHERE b."clientId" = ${clientId}
        AND b."status"::text = ${BookingStatus.COMPLETED}
        AND b."deletedAt" IS NULL
        AND ${activeLocationSql(Prisma.sql`b."locationId"`)}
        AND ${bookingItemKindSql('bi', StaffKind.PERSON)}
      GROUP BY bi."staffId"
      ORDER BY COUNT(DISTINCT b."id") DESC, MAX(b."startAt") DESC, bi."staffId" ASC
      LIMIT 1
    `);
    return rows[0]?.staffId ?? null;
  }

  /** Live bookings by outcome, plus the span of the completed visits. */
  async visitCounts(clientId: string): Promise<ClientVisitCounts> {
    const live: Prisma.BookingWhereInput = {
      clientId,
      deletedAt: null,
      location: ACTIVE_LOCATION_WHERE,
    };
    const [groups, span] = await Promise.all([
      this.db.booking.groupBy({
        by: ['status', 'cancellationInitiator'],
        where: {
          ...live,
          status: {
            in: [
              BookingStatus.COMPLETED,
              BookingStatus.NO_SHOW,
              BookingStatus.CANCELLED,
            ],
          },
        },
        _count: { _all: true },
      }),
      this.db.booking.aggregate({
        where: { ...live, status: BookingStatus.COMPLETED },
        _min: { startAt: true },
        _max: { startAt: true },
      }),
    ]);
    const countOf = (
      status: BookingStatus,
      initiator?: CancellationInitiator,
    ): number =>
      groups
        .filter(
          (group) =>
            group.status === status &&
            (initiator === undefined ||
              group.cancellationInitiator === initiator),
        )
        .reduce((sum, group) => sum + group._count._all, 0);
    return {
      completed: countOf(BookingStatus.COMPLETED),
      noShows: countOf(BookingStatus.NO_SHOW),
      cancelled: countOf(BookingStatus.CANCELLED),
      // Who decided to cancel (R7), not the channel.
      cancelledByClient: countOf(
        BookingStatus.CANCELLED,
        CancellationInitiator.CLIENT,
      ),
      cancelledByStaff: countOf(
        BookingStatus.CANCELLED,
        CancellationInitiator.SALON,
      ),
      firstAt: span._min.startAt,
      lastAt: span._max.startAt,
    };
  }

  /** Locations with a live booking of the client, of any status. */
  async bookedLocationIds(clientId: string): Promise<string[]> {
    const rows = await this.db.booking.findMany({
      where: { clientId, deletedAt: null, location: ACTIVE_LOCATION_WHERE },
      distinct: ['locationId'],
      select: { locationId: true },
    });
    return rows.map((row) => row.locationId);
  }

  /** The nearest PENDING or CONFIRMED booking that starts after `now`, in any location. */
  nextBooking(clientId: string, now: Date): Promise<BookingWithItems | null> {
    return this.db.booking.findFirst({
      where: {
        clientId,
        deletedAt: null,
        location: ACTIVE_LOCATION_WHERE,
        status: { in: [...ACTIVE_BOOKING_STATUSES] },
        startAt: { gt: now },
      },
      orderBy: [{ startAt: 'asc' }, { id: 'asc' }],
      include: bookingWithItemsInclude,
    });
  }

  /** Completed visits of the client, oldest first, with the services part of their money. */
  async completedVisits(
    clientId: string,
    tx: Prisma.TransactionClient = this.db,
  ): Promise<ClientVisitRow[]> {
    const rows = await tx.$queryRaw<
      Array<{
        bookingId: string;
        locationId: string;
        startAt: Date;
        services: string;
        discount: string;
      }>
    >(Prisma.sql`
      SELECT b."id" AS "bookingId",
             b."locationId" AS "locationId",
             b."startAt" AS "startAt",
             totals."services"::text AS "services",
             totals."discount"::text AS "discount"
      FROM "Booking" b
      LEFT JOIN LATERAL (
        SELECT COALESCE(SUM(COALESCE(i."customPrice", i."chargedPrice")), 0) AS "services",
               COALESCE(SUM(CASE WHEN i."customPrice" IS NULL THEN i."discountTotal" ELSE 0 END), 0) AS "discount"
        FROM "BookingItem" i
        WHERE i."bookingId" = b."id"
      ) totals ON TRUE
      WHERE b."clientId" = ${clientId}
        AND ${this.completedLiveSql()}
      ORDER BY b."startAt" ASC, b."id" ASC
    `);
    return rows.map((row) => ({
      bookingId: row.bookingId,
      locationId: row.locationId,
      startAt: new Date(row.startAt),
      services: MoneyUtils.decimal(row.services),
      discount: MoneyUtils.decimal(row.discount),
    }));
  }

  /** Services of the completed visits per service and location: visits with it (a company counts once) and money. */
  topServices(clientId: string): Promise<ClientTopRow[]> {
    return this.topRows(
      clientId,
      Prisma.sql`bi."serviceId"`,
      Prisma.sql`bi."serviceTitle"`,
      Prisma.sql`COUNT(DISTINCT b."id")::int`,
      Prisma.sql`TRUE`,
    );
  }

  /** Masters (people only) of the completed visits per member: visits they took part in and their money. */
  topStaff(clientId: string): Promise<ClientTopRow[]> {
    return this.topRows(
      clientId,
      Prisma.sql`bi."staffId"`,
      Prisma.sql`bi."staffName"`,
      Prisma.sql`COUNT(DISTINCT b."id")::int`,
      bookingItemKindSql('bi', StaffKind.PERSON),
    );
  }

  /** Ids of the completed visits of the client. Embedded in order scans. */
  clientVisitIdsSql(clientId: string): Prisma.Sql {
    return Prisma.sql`
      SELECT b."id"
      FROM "Booking" b
      WHERE b."clientId" = ${clientId}
        AND ${this.completedLiveSql()}
    `;
  }

  /**
   * The booking with this id is a completed visit of a live booking in an active location
   * (any client). False for a null id. Embedded in order scans.
   */
  completedVisitExistsSql(bookingId: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`EXISTS (
      SELECT 1 FROM "Booking" b
      WHERE b."id" = ${bookingId}
        AND ${this.completedLiveSql()}
    )`;
  }

  private async topRows(
    clientId: string,
    id: Prisma.Sql,
    title: Prisma.Sql,
    count: Prisma.Sql,
    lineCondition: Prisma.Sql,
  ): Promise<ClientTopRow[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        id: string;
        title: string;
        locationId: string;
        count: number;
        amount: string;
        lastAt: Date;
      }>
    >(Prisma.sql`
      SELECT ${id} AS "id",
             b."locationId" AS "locationId",
             (ARRAY_AGG(${title} ORDER BY b."startAt" DESC))[1] AS "title",
             ${count} AS "count",
             COALESCE(SUM(COALESCE(bi."customPrice", bi."chargedPrice")), 0)::text AS "amount",
             MAX(b."startAt") AS "lastAt"
      FROM "Booking" b
      JOIN "BookingItem" bi ON bi."bookingId" = b."id"
      WHERE b."clientId" = ${clientId}
        AND ${this.completedLiveSql()}
        AND ${lineCondition}
      GROUP BY ${id}, b."locationId"
    `);
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      locationId: row.locationId,
      count: row.count,
      amount: MoneyUtils.decimal(row.amount),
      lastAt: new Date(row.lastAt),
    }));
  }

  /** Booking `b` is completed, not deleted and in an active location. */
  private completedLiveSql(): Prisma.Sql {
    return Prisma.sql`b."status"::text = ${BookingStatus.COMPLETED}
      AND b."deletedAt" IS NULL
      AND ${activeLocationSql(Prisma.sql`b."locationId"`)}`;
  }
}
