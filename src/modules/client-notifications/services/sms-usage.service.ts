import { Injectable } from '@nestjs/common';
import { Prisma, SmsMessageStatus } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';
import { SMS_TAKEN_STATUSES } from '../../sms-connection/constants/sms-taken-statuses.constants.js';
import { SalonSmsSnapshot } from '../interfaces/salon-sms-snapshot.interface.js';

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

  /** Sending of every salon since `since`, for the health page. */
  async healthSnapshot(since: Date): Promise<SalonSmsSnapshot> {
    const [rows, last] = await Promise.all([
      this.db.smsMessage.groupBy({
        by: ['locationId', 'status'],
        where: { createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.db.smsMessage.findFirst({
        where: { sentAt: { not: null } },
        orderBy: { sentAt: 'desc' },
        select: { sentAt: true },
      }),
    ]);
    const total = (statuses: readonly SmsMessageStatus[]) =>
      rows
        .filter((row) => statuses.includes(row.status))
        .reduce((sum, row) => sum + row._count._all, 0);
    return {
      sent: total(SMS_TAKEN_STATUSES),
      failed: total([SmsMessageStatus.FAILED, SmsMessageStatus.NOT_DELIVERED]),
      failingSalons: rows.filter(
        (row) => row.status === SmsMessageStatus.FAILED,
      ).length,
      lastSentAt: last?.sentAt ?? null,
    };
  }
}
