import { Injectable } from '@nestjs/common';
import { LoyaltyAccountType, LoyaltyEntryKind, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';

const BONUS_OPERATIONS = [
  LoyaltyEntryKind.EARN,
  LoyaltyEntryKind.WELCOME,
  LoyaltyEntryKind.REFERRAL,
  LoyaltyEntryKind.GRANT,
  LoyaltyEntryKind.DEDUCT,
  LoyaltyEntryKind.REDEEM,
];
const SOLD_TYPES = [
  LoyaltyAccountType.CERTIFICATE,
  LoyaltyAccountType.ABONEMENT,
];

/** Bonus operations and sold certificates and abonements, for the platform admin panel. */
@Injectable()
export class LoyaltyUsageService {
  constructor(private readonly db: DatabaseService) {}

  /** Accruals and write-offs somebody caused; expiry is the job of the system. */
  bonusUsageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`e."occurredAt"`;
    const zone = Prisma.sql`COALESCE(l."timezone", 'UTC')`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT a."brandId", ${localDaySql(at, zone)} AS "day", count(*)::int AS "uses"
      FROM "LoyaltyEntry" e
      JOIN "LoyaltyAccount" a ON a."id" = e."accountId"
      LEFT JOIN "Location" l ON l."id" = e."locationId"
      WHERE a."type"::text = ${LoyaltyAccountType.BONUS}
        AND e."kind"::text IN (${Prisma.join(BONUS_OPERATIONS)})
        AND ${localDaysSql(at, zone, from, to)}
      GROUP BY 1, 2`);
  }

  soldAccountsUsageByDay(from: string, to: string): Promise<DailyUsage[]> {
    const at = Prisma.sql`a."issuedAt"`;
    const zone = Prisma.sql`COALESCE(l."timezone", 'UTC')`;
    return this.db.$queryRaw<DailyUsage[]>(Prisma.sql`
      SELECT a."brandId", ${localDaySql(at, zone)} AS "day", count(*)::int AS "uses"
      FROM "LoyaltyAccount" a
      LEFT JOIN "Location" l ON l."id" = a."soldLocationId"
      WHERE a."type"::text IN (${Prisma.join(SOLD_TYPES)})
        AND a."voidedAt" IS NULL
        AND ${localDaysSql(at, zone, from, to)}
      GROUP BY 1, 2`);
  }
}
