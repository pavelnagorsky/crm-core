import { Injectable } from '@nestjs/common';
import { OrderStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../../shared/database/fragments/local-day.sql.js';
import { DailyUsage } from '../../../../shared/platform-usage/daily-usage.interface.js';
import { DirectSaleDayCount } from '../interfaces/direct-sale-day-count.interface.js';

const ZONE = Prisma.sql`l."timezone"`;
const CREATED_AT = Prisma.sql`o."createdAt"`;

/** Sales without a visit, for the platform admin panel: the sale of a visit is counted with its booking. */
@Injectable()
export class OrderActivityService {
  constructor(private readonly db: DatabaseService) {}

  /** Where a recompute of the history starts. */
  async firstCreatedAt(): Promise<Date | null> {
    const { _min } = await this.db.order.aggregate({
      _min: { createdAt: true },
    });
    return _min.createdAt;
  }

  async directDailyCounts(
    from: string,
    to: string,
    brandIds?: readonly string[],
  ): Promise<DirectSaleDayCount[]> {
    if (brandIds?.length === 0) return [];
    const scope = brandIds
      ? Prisma.sql`AND l."brandId" IN (${Prisma.join(brandIds)})`
      : Prisma.empty;
    return this.db.$queryRaw<DirectSaleDayCount[]>(Prisma.sql`
      SELECT l."brandId", ${localDaySql(CREATED_AT, ZONE)} AS "day", count(*)::int AS "sales"
      FROM "Order" o
      JOIN "Location" l ON l."id" = o."locationId"
      WHERE o."bookingId" IS NULL
        AND o."status"::text <> ${OrderStatus.VOIDED}
        AND ${localDaysSql(CREATED_AT, ZONE, from, to)} ${scope}
      GROUP BY 1, 2`);
  }

  async usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const rows = await this.directDailyCounts(from, to);
    return rows.map(({ brandId, day, sales }) => ({
      brandId,
      day,
      uses: sales,
    }));
  }
}
