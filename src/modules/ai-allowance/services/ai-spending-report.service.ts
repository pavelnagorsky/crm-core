import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../database/database.service.js';
import { BrandService } from '../../brand/services/brand.service.js';
import {
  AiSpending,
  BrandAiSpending,
} from '../interfaces/ai-spending.interface.js';

const SPENT = {
  requests: true,
  inputTokens: true,
  outputTokens: true,
  cost: true,
} satisfies Prisma.AiSpendingDailySumAggregateInputType;

/** What the AI costs, for Klendo. */
@Injectable()
export class AiSpendingReportService {
  constructor(
    private readonly db: DatabaseService,
    private readonly brands: BrandService,
  ) {}

  /** By business and feature, the most expensive first. */
  async ofMonth(
    month: string,
  ): Promise<{ total: AiSpending; brands: BrandAiSpending[] }> {
    const where = { day: daysOf(month) };
    const [total, rows] = await Promise.all([
      this.db.aiSpendingDaily.aggregate({ where, _sum: SPENT }),
      this.db.aiSpendingDaily.groupBy({
        by: ['brandId', 'feature'],
        where,
        orderBy: { _sum: { cost: 'desc' } },
        _sum: SPENT,
      }),
    ]);
    const names = await this.brands.findNames(rows.map((row) => row.brandId));
    return {
      total: spendingOf(total._sum),
      brands: rows.map(({ brandId, feature, _sum }) => ({
        brandId,
        brandName: names.get(brandId) ?? '',
        feature,
        ...spendingOf(_sum),
      })),
    };
  }
}

function daysOf(month: string): { gte: Date; lt: Date } {
  const [year, number] = month.split('-').map(Number);
  return {
    gte: new Date(Date.UTC(year, number - 1, 1)),
    lt: new Date(Date.UTC(year, number, 1)),
  };
}

function spendingOf(sum: {
  [K in keyof AiSpending]: AiSpending[K] | null;
}): AiSpending {
  return {
    requests: sum.requests ?? 0,
    inputTokens: sum.inputTokens ?? 0,
    outputTokens: sum.outputTokens ?? 0,
    cost: sum.cost ?? new Prisma.Decimal(0),
  };
}
