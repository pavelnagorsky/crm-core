import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AiUsageService } from './ai-usage.service.js';

const DAY = new Date('2026-12-21T00:00:00Z');
const BRAND_1 = 'brand-1';
const BRAND_2 = 'brand-2';

function setup() {
  const db = {
    assistantToolCall: { groupBy: vi.fn(), deleteMany: vi.fn() },
    aiUsageDaily: {
      deleteMany: vi.fn(() => 'deleted'),
      createMany: vi.fn(() => 'created'),
      findMany: vi.fn(),
    },
    $transaction: vi.fn(async () => []),
  };
  return { db, service: new AiUsageService(testDb(db)) };
}

const group = (
  brandId: string,
  clientName: string,
  tool: string,
  ok: boolean,
  count: number,
) => ({ brandId, clientName, tool, ok, _count: { _all: count } });

describe('AiUsageService', () => {
  describe('summarizeDay', () => {
    it('folds the brand calls of one UTC day into totals with their errors', async () => {
      const { db, service } = setup();
      db.assistantToolCall.groupBy.mockResolvedValue([
        group(BRAND_1, 'Claude', 'get_day', true, 5),
        group(BRAND_1, 'Claude', 'get_day', false, 2),
        group(BRAND_1, 'Claude', 'get_report', true, 1),
        group(BRAND_2, 'Cursor', 'get_day', true, 3),
      ]);
      await service.summarizeDay('2026-12-21');

      expect(db.assistantToolCall.groupBy).toHaveBeenCalledWith(
        expect.objectContaining({
          where: {
            brandId: { not: null },
            createdAt: { gte: DAY, lt: new Date('2026-12-22T00:00:00Z') },
          },
        }),
      );
      expect(db.aiUsageDaily.createMany).toHaveBeenCalledWith({
        data: [
          {
            day: DAY,
            brandId: BRAND_1,
            clientName: 'Claude',
            tool: 'get_day',
            calls: 7,
            errors: 2,
          },
          {
            day: DAY,
            brandId: BRAND_1,
            clientName: 'Claude',
            tool: 'get_report',
            calls: 1,
            errors: 0,
          },
          {
            day: DAY,
            brandId: BRAND_2,
            clientName: 'Cursor',
            tool: 'get_day',
            calls: 3,
            errors: 0,
          },
        ],
      });
    });

    it('replaces the rows of the day in the same transaction, so a second run does not double them', async () => {
      const { db, service } = setup();
      db.assistantToolCall.groupBy.mockResolvedValue([]);
      await service.summarizeDay('2026-12-21');
      expect(db.aiUsageDaily.deleteMany).toHaveBeenCalledWith({
        where: { day: DAY },
      });
      expect(db.$transaction).toHaveBeenCalledWith(
        ['deleted', 'created'],
        undefined,
      );
    });
  });

  describe('cleanCallLog', () => {
    it('deletes calls older than 90 days', async () => {
      const { db, service } = setup();
      db.assistantToolCall.deleteMany.mockResolvedValue({ count: 3 });
      vi.useFakeTimers({ now: new Date('2026-12-22T03:30:00Z') });
      try {
        await service.cleanCallLog();
      } finally {
        vi.useRealTimers();
      }
      expect(db.assistantToolCall.deleteMany).toHaveBeenCalledWith({
        where: { createdAt: { lt: new Date('2026-09-23T03:30:00Z') } },
      });
    });
  });

  describe('stats', () => {
    const NOW = new Date('2026-12-22T10:00:00Z');
    const row = (
      day: string,
      brandId: string,
      clientName: string,
      tool: string,
      calls: number,
      errors = 0,
    ) => ({
      day: new Date(`${day}T00:00:00Z`),
      brandId,
      clientName,
      tool,
      calls,
      errors,
    });

    it('reads the last 30 days of totals', async () => {
      const { db, service } = setup();
      db.aiUsageDaily.findMany.mockResolvedValue([]);
      await service.stats(NOW);
      expect(db.aiUsageDaily.findMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { day: { gte: new Date('2026-11-22T00:00:00Z') } },
        }),
      );
    });

    it('counts brands active in the last 7 days, programs and tools, the busiest first', async () => {
      const { db, service } = setup();
      db.aiUsageDaily.findMany.mockResolvedValue([
        row('2026-12-20', BRAND_1, 'Claude', 'get_day', 10, 1),
        row('2026-12-10', BRAND_2, 'Claude', 'get_day', 4),
        row('2026-12-10', BRAND_2, 'Cursor', 'get_report', 6, 2),
        row('2026-12-01', BRAND_1, 'Claude', 'get_report', 1),
      ]);
      expect(await service.stats(NOW)).toEqual({
        activeBrands: 1,
        calls: 21,
        programs: [
          { clientName: 'Claude', brands: 2, calls: 15 },
          { clientName: 'Cursor', brands: 1, calls: 6 },
        ],
        tools: [
          { tool: 'get_day', calls: 14, errors: 1 },
          { tool: 'get_report', calls: 7, errors: 2 },
        ],
      });
    });

    it('is empty without totals', async () => {
      const { db, service } = setup();
      db.aiUsageDaily.findMany.mockResolvedValue([]);
      expect(await service.stats(NOW)).toEqual({
        activeBrands: 0,
        calls: 0,
        programs: [],
        tools: [],
      });
    });
  });
});
