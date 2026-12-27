import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';

/** SMS sent by businesses, for the platform admin panel. */
@Injectable()
export class SmsUsageService {
  constructor(private readonly db: DatabaseService) {}

  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`s."sentAt"`;
    const zone = Prisma.sql`l."timezone"`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT l."brandId", ${localDaySql(at, zone)} AS "day", count(*)::int AS "uses"
      FROM "SmsMessage" s
      JOIN "Location" l ON l."id" = s."locationId"
      WHERE ${localDaysSql(at, zone, from, to)}
      GROUP BY 1, 2`);
  }
}
