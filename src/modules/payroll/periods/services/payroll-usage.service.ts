import { Injectable } from '@nestjs/common';
import { PayrollPeriodStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../../shared/database/fragments/local-day.sql.js';
import { DailyUsage } from '../../../../shared/platform-usage/daily-usage.interface.js';

/** Approved payroll periods, for the platform admin panel. */
@Injectable()
export class PayrollUsageService {
  constructor(private readonly db: DatabaseService) {}

  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`p."approvedAt"`;
    const zone = Prisma.sql`l."timezone"`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT l."brandId", ${localDaySql(at, zone)} AS "day", count(*)::int AS "uses"
      FROM "PayrollPeriod" p
      JOIN "Location" l ON l."id" = p."locationId"
      WHERE p."status"::text IN (${PayrollPeriodStatus.APPROVED}, ${PayrollPeriodStatus.PAID})
        AND ${localDaysSql(at, zone, from, to)}
      GROUP BY 1, 2`);
  }
}
