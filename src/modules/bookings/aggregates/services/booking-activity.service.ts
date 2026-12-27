import { Injectable } from '@nestjs/common';
import {
  BookingChannel,
  BookingStatus,
  Prisma,
  StaffKind,
} from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../../shared/database/fragments/local-day.sql.js';
import { DailyUsage } from '../../../../shared/platform-usage/daily-usage.interface.js';
import { BookingDayCount } from '../../interfaces/booking-day-count.interface.js';

const ZONE = Prisma.sql`l."timezone"`;
const CREATED_AT = Prisma.sql`b."createdAt"`;
const END_AT = Prisma.sql`b."endAt"`;
const START_AT = Prisma.sql`b."startAt"`;
const CLIENT_CHANNELS = [
  BookingChannel.PUBLIC_PAGE,
  BookingChannel.WIDGET,
  BookingChannel.BOT,
];
/** The bot has a feature of its own (CLIENT_BOT). */
const PAGE_CHANNELS = [BookingChannel.PUBLIC_PAGE, BookingChannel.WIDGET];

/**
 * A participant row the system made: the nightly series fill books permanent members months ahead, so its
 * creation says nothing about anyone working in the product.
 */
const SYSTEM_MADE = Prisma.sql`(b."groupSessionId" IS NOT NULL
  AND b."channel"::text = ${BookingChannel.MANUAL}
  AND b."createdByUserId" IS NULL
  AND b."createdByStaffId" IS NULL)`;

/**
 * What businesses did with bookings, for the platform admin panel. Deleted bookings count: the product was
 * used. A system-made participant row counts on the day of its class, once it has taken place.
 */
@Injectable()
export class BookingActivityService {
  constructor(private readonly db: DatabaseService) {}

  /** Where a recompute of the history starts. */
  async firstCreatedAt(): Promise<Date | null> {
    const { _min } = await this.db.booking.aggregate({
      _min: { createdAt: true },
    });
    return _min.createdAt;
  }

  async dailyCounts(
    from: string,
    to: string,
    brandIds?: readonly string[],
  ): Promise<BookingDayCount[]> {
    if (brandIds?.length === 0) return [];
    const scope = brandIds
      ? Prisma.sql`AND l."brandId" IN (${Prisma.join(brandIds)})`
      : Prisma.empty;
    return this.db.$queryRaw<BookingDayCount[]>(Prisma.sql`
      SELECT t."brandId", t."day",
             count(*)::int AS "bookings",
             count(*) FILTER (WHERE t."online")::int AS "online"
      FROM (
        SELECT l."brandId", ${localDaySql(CREATED_AT, ZONE)} AS "day",
               b."channel"::text IN (${Prisma.join(CLIENT_CHANNELS)}) AS "online"
        FROM "Booking" b
        JOIN "Location" l ON l."id" = b."locationId"
        WHERE ${localDaysSql(CREATED_AT, ZONE, from, to)}
          AND NOT ${SYSTEM_MADE} ${scope}
        UNION ALL
        SELECT l."brandId", ${localDaySql(START_AT, ZONE)} AS "day", FALSE AS "online"
        FROM "Booking" b
        JOIN "Location" l ON l."id" = b."locationId"
        WHERE ${localDaysSql(START_AT, ZONE, from, to)}
          AND ${SYSTEM_MADE}
          AND b."endAt" <= now() AT TIME ZONE 'UTC'
          AND b."status"::text <> ${BookingStatus.CANCELLED}
          AND b."deletedAt" IS NULL ${scope}
      ) t
      GROUP BY 1, 2`);
  }

  /** Bookings made on the booking page or in the widget, by creation day. */
  onlineUsageByDay(from: string, to: string): Promise<DailyUsage[]> {
    return this.createdUsage(
      from,
      to,
      Prisma.sql`b."channel"::text IN (${Prisma.join(PAGE_CHANNELS)})`,
    );
  }

  /** Bookings of a room or a device, by creation day. */
  rentalUsageByDay(from: string, to: string): Promise<DailyUsage[]> {
    return this.createdUsage(
      from,
      to,
      Prisma.sql`NOT ${SYSTEM_MADE} AND EXISTS (
        SELECT 1 FROM "BookingItem" i
        WHERE i."bookingId" = b."id" AND i."staffKind"::text = ${StaffKind.RESOURCE})`,
    );
  }

  /** Group classes that took place with at least one participant, by the day of the class. */
  groupClassUsageByDay(from: string, to: string): Promise<DailyUsage[]> {
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT l."brandId", ${localDaySql(END_AT, ZONE)} AS "day",
             count(DISTINCT b."groupSessionId")::int AS "uses"
      FROM "Booking" b
      JOIN "Location" l ON l."id" = b."locationId"
      WHERE b."groupSessionId" IS NOT NULL
        AND b."deletedAt" IS NULL
        AND b."status"::text <> ${BookingStatus.CANCELLED}
        AND b."endAt" <= now() AT TIME ZONE 'UTC'
        AND ${localDaysSql(END_AT, ZONE, from, to)}
      GROUP BY 1, 2`);
  }

  private createdUsage(
    from: string,
    to: string,
    condition: Prisma.Sql,
  ): Promise<DailyUsage[]> {
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT l."brandId", ${localDaySql(CREATED_AT, ZONE)} AS "day", count(*)::int AS "uses"
      FROM "Booking" b
      JOIN "Location" l ON l."id" = b."locationId"
      WHERE ${localDaysSql(CREATED_AT, ZONE, from, to)} AND ${condition}
      GROUP BY 1, 2`);
  }
}
