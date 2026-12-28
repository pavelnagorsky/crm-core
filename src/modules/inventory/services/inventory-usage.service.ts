import { Injectable } from '@nestjs/common';
import { InventoryDocumentStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';
import { FOUND_ON_SALE_REASON } from '../constants/inventory-shortfall.constants.js';

/** Posted stock documents, for the platform admin panel. */
@Injectable()
export class InventoryUsageService {
  constructor(private readonly db: DatabaseService) {}

  /** Documents a sale posts by itself are no work with the stock. */
  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`d."postedAt"`;
    const zone = Prisma.sql`l."timezone"`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT l."brandId", ${localDaySql(at, zone)} AS "day", count(*)::int AS "uses"
      FROM "InventoryDocument" d
      JOIN "Location" l ON l."id" = d."locationId"
      WHERE d."status"::text = ${InventoryDocumentStatus.POSTED}
        AND d."reason" IS DISTINCT FROM ${FOUND_ON_SALE_REASON}
        AND ${localDaysSql(at, zone, from, to)}
      GROUP BY 1, 2`);
  }
}
