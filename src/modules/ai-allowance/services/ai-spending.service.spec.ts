import { AiFeature, BillingSettings, Prisma } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AiCeilingStep } from '../enums/ai-ceiling-step.enum.js';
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
    testDb(db),
    {
      get: async () => ({
        aiDailySpendingLimit: limit,
        aiClientDailySpendingLimit: 20,
      }),
    } as never,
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
    expect(publish.mock.calls[0][1]).toMatchObject({
      data: { feature: scope.feature, day: '2026-12-25', limit: 10 },
    });
    const told = setup({ sum: '10', first: false });
    await told.service.record(scope, spent, NOW);
    expect(told.publish).not.toHaveBeenCalled();
  });

  it.each([
    [null, 10, true, false],
    ['9.999999', 10, true, false],
    ['10', 10, true, true],
    ['4.999999', 10, false, false],
    ['5', 10, false, true],
    [null, 0, true, true],
  ])(
    'spent %s of %i, paid %s: paused %s',
    async (sum, limit, hasPaid, over) => {
      const { service, db } = setup({ sum, limit });
      await expect(
        inTransaction(db, () =>
          service.isOver(scope.feature, { hasPaid }, NOW),
        ),
      ).resolves.toBe(over);
      expect(db.aiSpendingDaily.aggregate.mock.calls[0][0].where).toEqual({
        day,
        feature: scope.feature,
      });
    },
  );

  describe('the AI for clients', () => {
    const client = { brandId: 'b', feature: AiFeature.CLIENT_BOOKING };

    it.each([
      ['9.99', false, false],
      ['10', false, true],
      ['39.99', true, false],
      ['40', true, true],
    ])('spent %s of 20, paid %s: paused %s', async (sum, hasPaid, over) => {
      const { service, db } = setup({ sum });
      await expect(
        inTransaction(db, () =>
          service.isOver(client.feature, { hasPaid }, NOW),
        ),
      ).resolves.toBe(over);
    });

    it('inside a transaction the limit is of its settings', async () => {
      const { service, db } = setup({ sum: '10' });
      const settings = { aiClientDailySpendingLimit: 5 } as BillingSettings;
      await expect(
        inTransaction(db, () =>
          service.isOver(client.feature, { hasPaid: true, settings }, NOW),
        ),
      ).resolves.toBe(true);
    });

    it.each([
      ['9.99', []],
      ['10', [AiCeilingStep.TRIALS_PAUSED]],
      ['20', [AiCeilingStep.TRIALS_PAUSED, AiCeilingStep.LIMIT_REACHED]],
    ])('spent %s: Klendo is told %j', async (sum, steps) => {
      const { service, publish } = setup({ sum });
      await service.record(client, spent, NOW);
      expect(publish.mock.calls.map(([, { data }]) => data.step)).toEqual(
        steps,
      );
    });
  });
});
