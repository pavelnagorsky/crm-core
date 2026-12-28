import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { localDaysSql } from '../../../../shared/database/fragments/local-day.sql.js';
import { PopularService } from '../../interfaces/popular-service.interface.js';
import { serviceNameKey } from '../rules/service-name-key.js';
import { SYSTEM_MADE_SQL } from '../rules/system-made.sql.js';

/** What businesses are booked for, across all of them: for the platform admin panel. */
@Injectable()
export class ServicePopularityService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Services of the bookings made on the days `from`..`to` (both included, days of the location), done by at least
   * `minBusinesses` of the businesses; the most booked first. The names are grouped by `serviceNameKey`.
   */
  async popular(
    brandIds: string[],
    from: string,
    to: string,
    minBusinesses: number,
  ): Promise<PopularService[]> {
    const source = Prisma.sql`
      FROM "Booking" b
      JOIN "Location" l ON l."id" = b."locationId"
      JOIN "BookingItem" i ON i."bookingId" = b."id"
      WHERE l."brandId" = ANY(${brandIds}::text[])
        AND ${localDaysSql(Prisma.sql`b."createdAt"`, Prisma.sql`l."timezone"`, from, to)}
        AND NOT ${SYSTEM_MADE_SQL}`;
    const names = await this.db.$queryRaw<{ title: string }[]>`
      SELECT DISTINCT i."serviceTitle" AS "title" ${source}`;
    const known = names.flatMap(({ title }) => {
      const key = serviceNameKey(title);
      return key ? [{ title, key }] : [];
    });
    if (!known.length) return [];
    return this.db.$queryRaw<PopularService[]>`
      WITH names AS (
        SELECT * FROM unnest(
          ${known.map(({ title }) => title)}::text[], ${known.map(({ key }) => key)}::text[]
        ) AS n("title", "key")
      ), lines AS (
        SELECT i."serviceTitle" AS "title", l."brandId", l."currency", b."id" AS "bookingId",
               coalesce(i."customPrice", i."chargedPrice") AS "price"
        ${source}
      ), keyed AS (
        SELECT n."key", lines.* FROM lines JOIN names n ON n."title" = lines."title"
      ), totals AS (
        SELECT "key", mode() WITHIN GROUP (ORDER BY "title") AS "title",
               mode() WITHIN GROUP (ORDER BY "currency") AS "currency",
               count(DISTINCT "brandId")::int AS "businesses",
               count(DISTINCT "bookingId")::int AS "bookings"
        FROM keyed
        GROUP BY "key"
        HAVING count(DISTINCT "brandId") >= ${minBusinesses}
      )
      SELECT t."title", t."businesses", t."bookings", t."currency", round(avg(k."price"), 2) AS "averagePrice"
      FROM totals t
      JOIN keyed k ON k."key" = t."key" AND k."currency" = t."currency"
      GROUP BY t."key", t."title", t."businesses", t."bookings", t."currency"
      ORDER BY t."bookings" DESC, t."businesses" DESC, t."key"`;
  }
}
