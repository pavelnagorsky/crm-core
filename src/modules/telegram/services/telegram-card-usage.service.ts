import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { OPENED_CARD_KINDS } from '../constants/opened-card-kinds.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';

/** Cards the bot of the team sent, for the platform admin panel; screens a person opened are not counted. */
@Injectable()
export class TelegramCardUsageService {
  constructor(private readonly db: DatabaseService) {}

  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`c."createdAt"`;
    const zone = Prisma.sql`COALESCE(l."timezone", 'UTC')`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT c."brandId", ${localDaySql(at, zone)} AS "day", count(*)::int AS "uses"
      FROM "TelegramCard" c
      LEFT JOIN "Location" l ON l."id" = c."locationId"
      WHERE c."kind" NOT IN (${Prisma.join(OPENED_CARD_KINDS)})
        AND ${localDaysSql(at, zone, from, to)}
      GROUP BY 1, 2`);
  }
}
