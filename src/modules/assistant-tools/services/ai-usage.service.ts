import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { ExclusiveCron } from '../../../shared/cron/decorators/exclusive-cron.decorator.js';
import { TimeUtils } from '../../../shared/time/time.utils.js';
import {
  AI_USAGE_ACTIVE_DAYS,
  AI_USAGE_WINDOW_DAYS,
  TOOL_CALL_RETENTION_DAYS,
} from '../constants/tool-limits.js';
import { AiUsageStats } from '../interfaces/ai-usage-stats.interface.js';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The call log lives 90 days; a decision on a paid feature needs history. Every night yesterday's brand calls are
 * folded into `AiUsageDaily`, kept forever, and then the old log rows are deleted.
 */
@Injectable()
export class AiUsageService {
  private readonly logger = new Logger(AiUsageService.name);

  constructor(private readonly db: DatabaseService) {}

  /** Before the log cleanup at 03:30. */
  @ExclusiveCron('0 10 3 * * *', { name: 'assistant-tools.usage-daily' })
  async summarizeYesterday(): Promise<void> {
    const today = TimeUtils.dateOnlyStr(new Date());
    await this.summarizeDay(TimeUtils.addDaysStr(today, -1));
  }

  /** Totals of one UTC day; a second run for the same day replaces its rows. PLATFORM calls have no brand. */
  async summarizeDay(day: string): Promise<void> {
    const from = TimeUtils.dateOnly(day);
    const to = new Date(from.getTime() + DAY_MS);
    const rows = await this.db.assistantToolCall.groupBy({
      by: ['brandId', 'clientName', 'tool', 'ok'],
      where: { brandId: { not: null }, createdAt: { gte: from, lt: to } },
      _count: { _all: true },
    });
    const totals = new Map<string, Prisma.AiUsageDailyCreateManyInput>();
    for (const row of rows) {
      const key = `${row.brandId}\u0000${row.clientName}\u0000${row.tool}`;
      const total = totals.get(key) ?? {
        day: from,
        brandId: row.brandId!,
        clientName: row.clientName,
        tool: row.tool,
        calls: 0,
        errors: 0,
      };
      total.calls += row._count._all;
      if (!row.ok) total.errors += row._count._all;
      totals.set(key, total);
    }
    await this.db.$transaction([
      this.db.aiUsageDaily.deleteMany({ where: { day: from } }),
      this.db.aiUsageDaily.createMany({ data: [...totals.values()] }),
    ]);
  }

  @ExclusiveCron('0 30 3 * * *', { name: 'assistant-tools.call-log-cleanup' })
  async cleanCallLog(): Promise<void> {
    const before = new Date(Date.now() - TOOL_CALL_RETENTION_DAYS * DAY_MS);
    const { count } = await this.db.assistantToolCall.deleteMany({
      where: { createdAt: { lt: before } },
    });
    if (count)
      this.logger.log(
        `deleted ${count} tool calls older than ${TOOL_CALL_RETENTION_DAYS} days`,
      );
  }

  /** The last 30 full days of totals (today is summarized tomorrow). */
  async stats(now: Date): Promise<AiUsageStats> {
    const today = TimeUtils.dateOnlyStr(now);
    const since = TimeUtils.dateOnly(
      TimeUtils.addDaysStr(today, -AI_USAGE_WINDOW_DAYS),
    );
    const activeSince = TimeUtils.dateOnly(
      TimeUtils.addDaysStr(today, -AI_USAGE_ACTIVE_DAYS),
    );
    const rows = await this.db.aiUsageDaily.findMany({
      where: { day: { gte: since } },
      select: {
        day: true,
        brandId: true,
        clientName: true,
        tool: true,
        calls: true,
        errors: true,
      },
    });
    const active = new Set<string>();
    const programs = new Map<string, { brands: Set<string>; calls: number }>();
    const tools = new Map<string, { calls: number; errors: number }>();
    let calls = 0;
    for (const row of rows) {
      calls += row.calls;
      if (row.day >= activeSince) active.add(row.brandId);
      const program = programs.get(row.clientName) ?? {
        brands: new Set<string>(),
        calls: 0,
      };
      program.brands.add(row.brandId);
      program.calls += row.calls;
      programs.set(row.clientName, program);
      const tool = tools.get(row.tool) ?? { calls: 0, errors: 0 };
      tool.calls += row.calls;
      tool.errors += row.errors;
      tools.set(row.tool, tool);
    }
    return {
      activeBrands: active.size,
      calls,
      programs: [...programs]
        .map(([clientName, value]) => ({
          clientName,
          brands: value.brands.size,
          calls: value.calls,
        }))
        .sort((a, b) => b.calls - a.calls),
      tools: [...tools]
        .map(([tool, value]) => ({ tool, ...value }))
        .sort((a, b) => b.calls - a.calls),
    };
  }
}
