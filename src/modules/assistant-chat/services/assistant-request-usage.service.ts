import { Injectable } from '@nestjs/common';
import { AssistantRequestStatus, Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { DailyUsage } from '../../../shared/platform-usage/daily-usage.interface.js';
import {
  localDaySql,
  localDaysSql,
} from '../../../shared/database/fragments/local-day.sql.js';
import { AssistantHealthSnapshot } from '../interfaces/assistant-health-snapshot.interface.js';

/** Questions to the AI of the team, for the platform admin panel. One written in several messages is one. */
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
        AND "status" <> 'REPLACED'::"AssistantRequestStatus"
      GROUP BY 1, 2`);
  }

  /** Answers and failures since `since`, for the health page. */
  async healthSnapshot(since: Date): Promise<AssistantHealthSnapshot> {
    const [rows, last] = await Promise.all([
      this.db.assistantRequest.groupBy({
        by: ['status'],
        where: {
          status: {
            in: [AssistantRequestStatus.DONE, AssistantRequestStatus.FAILED],
          },
          createdAt: { gte: since },
        },
        _count: { _all: true },
      }),
      this.db.assistantRequest.findFirst({
        where: { status: AssistantRequestStatus.DONE },
        orderBy: { createdAt: 'desc' },
        select: { createdAt: true },
      }),
    ]);
    const count = (status: AssistantRequestStatus) =>
      rows.find((row) => row.status === status)?._count._all ?? 0;
    return {
      answered: count(AssistantRequestStatus.DONE),
      failed: count(AssistantRequestStatus.FAILED),
      lastAnswerAt: last?.createdAt ?? null,
    };
  }
}
