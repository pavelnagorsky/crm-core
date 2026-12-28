import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';

/** Calls of AI agents, for the platform admin panel. */
@Injectable()
export class AiToolUsageService {
  constructor(private readonly db: DatabaseService) {}

  /** The daily totals are kept by UTC day. */
  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT "brandId", to_char("day", 'YYYY-MM-DD') AS "day", sum("calls")::int AS "uses"
      FROM "AiUsageDaily"
      WHERE "day" BETWEEN ${from}::date AND ${to}::date
      GROUP BY 1, 2`);
  }
}
