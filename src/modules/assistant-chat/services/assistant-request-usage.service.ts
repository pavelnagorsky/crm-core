import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';

/** Questions to the AI of the team, for the platform admin panel. */
@Injectable()
export class AssistantRequestUsageService {
  constructor(private readonly db: DatabaseService) {}

  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`"createdAt"`;
    const utc = Prisma.sql`'UTC'`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT "brandId", ${localDaySql(at, utc)} AS "day", count(*)::int AS "uses"
      FROM "AssistantRequest"
      WHERE ${localDaysSql(at, utc, from, to)}
      GROUP BY 1, 2`);
  }
}
