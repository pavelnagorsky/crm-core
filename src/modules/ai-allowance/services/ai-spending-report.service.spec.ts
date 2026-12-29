import { AiFeature, Prisma } from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AiSpendingReportService } from './ai-spending-report.service.js';

it('what a month costs, by business and feature', async () => {
  const nothing = {
    requests: null,
    inputTokens: null,
    outputTokens: null,
    cost: null,
  };
  const _sum = {
    requests: 2,
    inputTokens: 9,
    outputTokens: 1,
    cost: new Prisma.Decimal('0.5'),
  };
  const feature = AiFeature.TEAM_ASSISTANT;
  const aiSpendingDaily = {
    aggregate: vi.fn().mockResolvedValue({ _sum: nothing }),
    groupBy: vi.fn().mockResolvedValue([
      { brandId: 'b', feature, _sum },
      { brandId: 'gone', feature, _sum },
    ]),
  };
  const service = new AiSpendingReportService(testDb({ aiSpendingDaily }), {
    findNames: async () => new Map([['b', 'Локон']]),
  } as never);
  const { total, brands } = await service.ofMonth('2026-12');
  expect(total).toMatchObject({ requests: 0, inputTokens: 0 });
  expect(total.cost.toFixed(2)).toBe('0.00');
  expect(brands).toMatchObject([
    { brandId: 'b', brandName: 'Локон', feature, requests: 2, inputTokens: 9 },
    { brandId: 'gone', brandName: '' },
  ]);
  expect(aiSpendingDaily.aggregate.mock.calls[0][0].where).toEqual({
    day: { gte: new Date('2026-12-01'), lt: new Date('2027-01-01') },
  });
});
