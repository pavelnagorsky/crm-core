import { Injectable } from '@nestjs/common';
import { ClientBotMessageStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';

/** Messages of the bots of salons, for the platform admin panel. */
@Injectable()
export class ClientBotUsageService {
  constructor(private readonly db: DatabaseService) {}

  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`m."createdAt"`;
    const zone = Prisma.sql`COALESCE(l."timezone", 'UTC')`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT b."brandId", ${localDaySql(at, zone)} AS "day", count(*)::int AS "uses"
      FROM "ClientBotMessage" m
      JOIN "ClientBotChat" c ON c."id" = m."chatId"
      JOIN "ClientBot" b ON b."id" = c."botId"
      LEFT JOIN "Location" l ON l."id" = c."locationId"
      WHERE m."status"::text <> ${ClientBotMessageStatus.FAILED}
        AND ${localDaysSql(at, zone, from, to)}
      GROUP BY 1, 2`);
  }
}
