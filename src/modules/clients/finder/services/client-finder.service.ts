import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { activeBrandSql } from '../../../../shared/database/fragments/active-business.sql.js';
import { PaginatedResult } from '../../../../shared/interfaces/paginated-result.interface.js';
import { shortTail } from '../../../../shared/phone/phone-text.js';
import { TimeUtils } from '../../../../shared/time/time.utils.js';
import { ClientBookingStatsService } from '../../../bookings/aggregates/services/client-booking-stats.service.js';
import { ClientFinderRequest } from '../interfaces/client-finder-request.interface.js';
import { ClientPhoneReach } from '../interfaces/client-phone-reach.interface.js';
import { FoundClient } from '../interfaces/found-client.interface.js';
import { clientFinderMatchSql } from '../rules/client-finder-sql.rules.js';

/** Finds a client by a name or a phone for a person who may not see every number of the business. */
@Injectable()
export class ClientFinderService {
  constructor(
    private readonly db: DatabaseService,
    private readonly bookings: ClientBookingStatsService,
  ) {}

  /** Those who come today go first, then the latest visitors. */
  async find({
    brandId,
    query,
    reach,
    locationIds,
    timezone,
    now,
    page,
    pageSize,
  }: ClientFinderRequest): Promise<PaginatedResult<FoundClient>> {
    const known = this.knownSql(reach);
    const where = Prisma.sql`c."brandId" = ${brandId}
      AND ${activeBrandSql(Prisma.sql`c."brandId"`)}
      AND ${clientFinderMatchSql(query.trim(), known)}`;
    const today = TimeUtils.zonedDateStr(now, timezone);
    const coming = this.bookings.clientIdsComingSql(
      locationIds,
      TimeUtils.zonedDateStart(today, timezone),
      TimeUtils.zonedDateStart(TimeUtils.addDaysStr(today, 1), timezone),
    );
    const [rows, counted] = await Promise.all([
      this.db.$queryRaw<FoundClient[]>`
        SELECT c."id", c."firstName", c."lastName", c."phone",
               ${known} AS "phoneVisible",
               COALESCE(a."visitsCount", 0) AS "visitsCount",
               a."lastVisitAt"
        FROM "Client" c
        LEFT JOIN "ClientActivity" a ON a."clientId" = c."id"
        WHERE ${where}
        ORDER BY (c."id" IN (${coming})) DESC, a."lastVisitAt" DESC NULLS LAST,
                 c."createdAt" DESC, c."id"
        LIMIT ${pageSize}::int OFFSET ${(page - 1) * pageSize}::int
      `,
      this.db.$queryRaw<Array<{ count: number }>>`
        SELECT COUNT(*)::int AS count FROM "Client" c WHERE ${where}
      `,
    ]);
    return {
      items: rows.map((row) => ({
        ...row,
        phone: row.phoneVisible ? row.phone : shortTail(row.phone),
      })),
      totalItems: counted[0].count,
    };
  }

  private knownSql(reach: ClientPhoneReach): Prisma.Sql {
    if (reach.all) return Prisma.sql`TRUE`;
    return Prisma.sql`c."id" IN (${this.bookings.clientIdsBookedSql(
      reach.locationIds,
      reach.staffIds,
    )})`;
  }
}
