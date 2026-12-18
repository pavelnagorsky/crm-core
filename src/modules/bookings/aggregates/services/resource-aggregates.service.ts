import { Injectable } from '@nestjs/common';
import { BookingStatus, Prisma, StaffKind } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { MoneyUtils } from '../../../../shared/money/money.utils.js';
import { AggregateRange } from '../../interfaces/aggregate-range.interface.js';
import { ResourceVisitPerformance } from '../../interfaces/resource-visit-performance.interface.js';
import { whereClause } from '../rules/booking-aggregate-sql.js';
import { bookingItemKindSql } from '../rules/booking-item-kind.sql.js';

/** Aggregates of resources (docs/resources-rental-tech.md, 8.7): lines of kind RESOURCE only. */
@Injectable()
export class ResourceAggregatesService {
  constructor(private readonly db: DatabaseService) {}

  /** Completed visits and the revenue of each resource with a line in the range. */
  async performance(range: AggregateRange): Promise<ResourceVisitPerformance[]> {
    const rows = await this.db.$queryRaw<
      Array<{ staffId: string; visits: bigint; revenue: string }>
    >(
      Prisma.sql`
        SELECT bi."staffId" AS "staffId",
               COUNT(DISTINCT b."id")::bigint AS visits,
               COALESCE(SUM(COALESCE(bi."customPrice", bi."chargedPrice")), 0)::text AS revenue
        FROM "Booking" b
        JOIN "BookingItem" bi ON bi."bookingId" = b."id"
        WHERE ${whereClause(range, [BookingStatus.COMPLETED])}
          AND ${bookingItemKindSql('bi', StaffKind.RESOURCE)}
        GROUP BY bi."staffId"
      `,
    );
    return rows.map((row) => ({
      staffId: row.staffId,
      visits: Number(row.visits),
      revenue: MoneyUtils.decimal(row.revenue),
    }));
  }
}
