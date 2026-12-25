import { AiFeature, Prisma } from '@prisma/client';
import { AiSpendingService } from './ai-spending.service.js';

const scope = { brandId: 'b', feature: AiFeature.TEAM_ASSISTANT };
const spent = { inputTokens: 9, outputTokens: 1, cost: 0.5 };
/** Already the 25th in Minsk. */
const NOW = new Date('2026-12-24T21:30:00Z');
const day = new Date('2026-12-25');

function setup({ sum = null as string | null, first = true, limit = 10 } = {}) {
  const aiSpendingDaily = {
    upsert: vi.fn(),
    aggregate: vi
      .fn()
      .mockResolvedValue({ _sum: { cost: sum && new Prisma.Decimal(sum) } }),
  };
  const db = { aiSpendingDaily, $transaction: (run: Function) => run({}) };
  const publish = vi.fn();
  const tryAcquire = vi.fn().mockResolvedValue(first);
  const service = new AiSpendingService(
    db as never,
    { get: async () => ({ aiDailySpendingLimit: limit }) } as never,
    { publish } as never,
    { tryAcquire },
  );
  return { service, db, publish, tryAcquire };
}

describe('AiSpendingService', () => {
  it('adds up a day of Minsk', async () => {
    const { service, db, publish } = setup({ sum: '9.99' });
    await service.record(scope, spent, NOW);
    expect(db.aiSpendingDaily.upsert).toHaveBeenCalledWith({
      where: { day_feature_brandId: { ...scope, day } },
      create: { ...scope, day, requests: 1, ...spent },
      update: {
        requests: { increment: 1 },
        inputTokens: { increment: 9 },
        outputTokens: { increment: 1 },
        cost: { increment: 0.5 },
      },
    });
    expect(publish).not.toHaveBeenCalled();
  });

  it('tells Klendo once that the feature is paused', async () => {
    const { service, publish, tryAcquire } = setup({ sum: '10' });
    await service.record(scope, spent, NOW);
    expect(tryAcquire.mock.calls[0][0]).toBe(
      'ai-paused:TEAM_ASSISTANT:2026-12-25:10',
    );
    expect(publish.mock.calls[0][2]).toMatchObject({
      data: { feature: scope.feature, day: '2026-12-25', limit: 10 },
    });
    const told = setup({ sum: '10', first: false });
    await told.service.record(scope, spent, NOW);
    expect(told.publish).not.toHaveBeenCalled();
  });

  it.each([
    [null, 10, false, false],
    ['9.999999', 10, false, false],
    ['10', 10, false, true],
    ['4.999999', 10, true, false],
    ['5', 10, true, true],
    [null, 0, false, true],
  ])(
    'spent %s of %i, trial %s: paused %s',
    async (sum, limit, isTrial, over) => {
      const { service, db } = setup({ sum, limit });
      await expect(
        service.isOver(scope.feature, { isTrial }, db as never, NOW),
      ).resolves.toBe(over);
      expect(db.aiSpendingDaily.aggregate.mock.calls[0][0].where).toEqual({
        day,
        feature: scope.feature,
      });
    },
  );
});
