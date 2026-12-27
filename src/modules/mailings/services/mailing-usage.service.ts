import { Injectable } from '@nestjs/common';
import { MailingSendStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';

/** Mailings of businesses, for the platform admin panel. */
@Injectable()
export class MailingUsageService {
  constructor(private readonly db: DatabaseService) {}

  /** A sent one-off mailing counts once, a scenario by each message it queued. */
  usageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const sentAt = Prisma.sql`c."sentAt"`;
    const sendAt = Prisma.sql`s."sendAt"`;
    const utc = Prisma.sql`'UTC'`;
    const zone = Prisma.sql`COALESCE(l."timezone", 'UTC')`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT t."brandId", t."day", count(*)::int AS "uses"
      FROM (
        SELECT c."brandId", ${localDaySql(sentAt, utc)} AS "day"
        FROM "MailingCampaign" c
        WHERE ${localDaysSql(sentAt, utc, from, to)}
        UNION ALL
        SELECT s."brandId", ${localDaySql(sendAt, zone)} AS "day"
        FROM "MailingSend" s
        LEFT JOIN "Location" l ON l."id" = s."locationId"
        WHERE s."scenario" IS NOT NULL
          AND s."status"::text = ${MailingSendStatus.QUEUED}
          AND s."sendAt" <= now() AT TIME ZONE 'UTC'
          AND ${localDaysSql(sendAt, zone, from, to)}
      ) t
      GROUP BY 1, 2`);
  }
}
