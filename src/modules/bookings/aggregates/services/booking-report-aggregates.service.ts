import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { BookingChannel } from '../../enums/booking-channel.enum.js';
import { BookingCancellationTotals } from '../../interfaces/booking-cancellation-totals.interface.js';
import { BookingChannelRow } from '../../interfaces/booking-channel-row.interface.js';
import { BookingLeadTimeRow } from '../../interfaces/booking-lead-time-row.interface.js';
import { BookingReportRange } from '../../interfaces/booking-report-range.interface.js';
import { OnlineBookingTotals } from '../../interfaces/online-booking-totals.interface.js';
import { NoShowClientRow } from '../../interfaces/no-show-client-row.interface.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { itemTotalsJoin, whereClause } from '../rules/booking-aggregate-sql.js';

/** Days after which a lead time stops mattering: the report has an "over a week" bucket. */
const LEAD_DAYS_CAP = 8;

const VIA_PAGE = Prisma.sql`(b."bookingPageId" IS NOT NULL OR b."bookingWidgetId" IS NOT NULL)`;

/** Bookings the report reads that no other aggregate answers: who made them, how early, and who cancels. */
@Injectable()
export class BookingReportAggregatesService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Bookings made in [from, to), by channel. Anchored on createdAt, like the traffic sources: a booking
   * counts when it was made, whatever its visit date.
   */
  async createdByChannel(
    range: BookingReportRange,
  ): Promise<BookingChannelRow[]> {
    const made = this.localTime('createdAt', range.timezone);
    const rows = await this.db.$queryRaw<
      Array<{
        channel: BookingChannel;
        byOwnStaff: boolean;
        offHours: boolean;
        count: bigint;
        cancelled: bigint;
      }>
    >(
      Prisma.sql`
        SELECT b."channel"::text AS channel,
               (b."createdByStaffId" IS NOT NULL AND EXISTS (
                 SELECT 1 FROM "BookingItem" bi
                 WHERE bi."bookingId" = b."id" AND bi."staffId" = b."createdByStaffId"
               )) AS "byOwnStaff",
               (EXTRACT(HOUR FROM ${made}) >= 20 OR EXTRACT(ISODOW FROM ${made}) >= 6) AS "offHours",
               COUNT(*)::bigint AS count,
               COUNT(*) FILTER (WHERE b."status"::text = ${BookingStatus.CANCELLED})::bigint AS cancelled
        FROM "Booking" b
        WHERE ${whereClause(range, undefined, 'createdAt')}
        GROUP BY 1, 2, 3
      `,
    );
    return rows.map((row) => ({
      channel: row.channel,
      byOwnStaff: row.byOwnStaff,
      offHours: row.offHours,
      count: Number(row.count),
      cancelled: Number(row.cancelled),
    }));
  }

  /** Bookings clients made themselves in [from, to), and what came of them. */
  async onlineTotals(range: BookingReportRange): Promise<OnlineBookingTotals> {
    const rows = await this.db.$queryRaw<
      Array<{
        bookings: bigint;
        came: bigint;
        newClients: bigint;
        revenue: string;
        pageBookings: bigint;
        pageCame: bigint;
      }>
    >(
      Prisma.sql`
        SELECT COUNT(*)::bigint AS bookings,
               COUNT(*) FILTER (WHERE b."status"::text = ${BookingStatus.COMPLETED})::bigint AS came,
               COUNT(c."id")::bigint AS "newClients",
               COALESCE(
                 SUM(item_totals.revenue) FILTER (WHERE b."status"::text = ${BookingStatus.COMPLETED}),
                 0
               )::text AS revenue,
               COUNT(*) FILTER (WHERE ${VIA_PAGE})::bigint AS "pageBookings",
               COUNT(*) FILTER (WHERE ${VIA_PAGE} AND b."status"::text = ${BookingStatus.COMPLETED})::bigint AS "pageCame"
        FROM "Booking" b
        LEFT JOIN "Client" c ON c."acquisitionBookingId" = b."id"
        ${itemTotalsJoin(range)}
        WHERE ${whereClause(range, undefined, 'createdAt')}
          AND (${VIA_PAGE} OR b."channel"::text = ${BookingChannel.BOT})
      `,
    );
    const row = rows[0];
    return {
      bookings: Number(row?.bookings ?? 0),
      came: Number(row?.came ?? 0),
      newClients: Number(row?.newClients ?? 0),
      revenue: MoneyUtils.decimal(row?.revenue ?? 0),
      viaPages: {
        bookings: Number(row?.pageBookings ?? 0),
        came: Number(row?.pageCame ?? 0),
      },
    };
  }

  /**
   * Visits starting in [from, to), by whole calendar days (location clock) between the booking and the visit.
   * A booking made after the visit started counts as the same day.
   */
  async leadTimes(range: BookingReportRange): Promise<BookingLeadTimeRow[]> {
    const visit = this.localTime('startAt', range.timezone);
    const made = this.localTime('createdAt', range.timezone);
    const days = Prisma.sql`GREATEST((${visit})::date - (${made})::date, 0)`;
    const rows = await this.db.$queryRaw<
      Array<{
        days: number;
        count: bigint;
        cancelled: bigint;
        totalDays: bigint;
      }>
    >(
      Prisma.sql`
        SELECT LEAST(${days}, ${LEAD_DAYS_CAP})::int AS days,
               COUNT(*)::bigint AS count,
               COUNT(*) FILTER (WHERE b."status"::text = ${BookingStatus.CANCELLED})::bigint AS cancelled,
               COALESCE(SUM(${days}), 0)::bigint AS "totalDays"
        FROM "Booking" b
        WHERE ${whereClause(range)}
        GROUP BY 1
      `,
    );
    return rows.map((row) => ({
      days: row.days,
      count: Number(row.count),
      cancelled: Number(row.cancelled),
      totalDays: Number(row.totalDays),
    }));
  }

  /** Who cancelled the visits starting in [from, to), and how many were cancelled late. */
  async cancellations(
    range: BookingReportRange,
  ): Promise<BookingCancellationTotals> {
    const rows = await this.db.$queryRaw<
      Array<{ byClient: bigint; bySalon: bigint; late: bigint }>
    >(
      Prisma.sql`
        SELECT COUNT(*) FILTER (WHERE b."cancellationInitiator"::text = 'CLIENT')::bigint AS "byClient",
               COUNT(*) FILTER (WHERE b."cancellationInitiator"::text = 'SALON')::bigint AS "bySalon",
               COUNT(*) FILTER (
                 WHERE b."cancelledAt" > b."startAt" - INTERVAL '24 hours'
               )::bigint AS late
        FROM "Booking" b
        WHERE ${whereClause(range, [BookingStatus.CANCELLED])}
      `,
    );
    const row = rows[0];
    return {
      byClient: Number(row?.byClient ?? 0),
      bySalon: Number(row?.bySalon ?? 0),
      late: Number(row?.late ?? 0),
    };
  }

  /** Clients with the most no-shows among the visits starting in [from, to), then with the most cancellations. */
  async noShowClients(
    range: BookingReportRange,
    limit: number,
  ): Promise<NoShowClientRow[]> {
    const rows = await this.db.$queryRaw<
      Array<{
        clientId: string;
        firstName: string;
        lastName: string;
        noShows: bigint;
        cancellations: bigint;
        bookings: bigint;
        lastVisitAt: Date | null;
      }>
    >(
      Prisma.sql`
        SELECT g."clientId", g."firstName", g."lastName", g."noShows", g."cancellations", g."bookings",
               (SELECT MAX(v."startAt") FROM "Booking" v
                WHERE v."clientId" = g."clientId" AND v."deletedAt" IS NULL
                  AND v."status"::text = ${BookingStatus.COMPLETED}) AS "lastVisitAt"
        FROM (
          SELECT b."clientId" AS "clientId",
                 (array_agg(b."clientFirstName" ORDER BY b."startAt" DESC))[1] AS "firstName",
                 (array_agg(b."clientLastName" ORDER BY b."startAt" DESC))[1] AS "lastName",
                 COUNT(*) FILTER (WHERE b."status"::text = ${BookingStatus.NO_SHOW})::bigint AS "noShows",
                 COUNT(*) FILTER (WHERE b."status"::text = ${BookingStatus.CANCELLED})::bigint AS cancellations,
                 COUNT(*)::bigint AS bookings
          FROM "Booking" b
          WHERE ${whereClause(range)} AND b."clientId" IS NOT NULL
          GROUP BY b."clientId"
          HAVING COUNT(*) FILTER (WHERE b."status"::text = ${BookingStatus.NO_SHOW}) > 0
        ) g
        ORDER BY g."noShows" DESC, g."cancellations" DESC, g."bookings" DESC
        LIMIT ${limit}
      `,
    );
    return rows.map((row) => ({
      clientId: row.clientId,
      firstName: row.firstName,
      lastName: row.lastName,
      noShows: Number(row.noShows),
      cancellations: Number(row.cancellations),
      bookings: Number(row.bookings),
      lastVisitAt: row.lastVisitAt ? new Date(row.lastVisitAt) : null,
    }));
  }

  /** `startAt` or `createdAt` (naive UTC `timestamp`) as the wall clock of the location. */
  private localTime(
    column: 'startAt' | 'createdAt',
    timezone: string,
  ): Prisma.Sql {
    return Prisma.sql`((b.${Prisma.raw(`"${column}"`)} AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})`;
  }
}
