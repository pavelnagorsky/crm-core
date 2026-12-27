import {
  NOW,
  plan,
  subscription,
} from '../../testing/admin-billing.fixtures.js';
import { AdminBillingPlansService } from './admin-billing-plans.service.js';

function setup(
  usage: Record<string, { staff: number; locations: number }> = {},
) {
  const plans = { update: vi.fn(), findAll: vi.fn() };
  const subscriptions = {
    findManyByPlan: vi.fn(),
    findMany: vi.fn().mockResolvedValue([]),
    countByPlan: vi.fn().mockResolvedValue(new Map()),
    invalidateMany: vi.fn(),
  };
  const billingUsage = {
    usageByBrands: vi.fn(
      async (ids: string[]) =>
        new Map(ids.map((id) => [id, usage[id] ?? { staff: 1, locations: 1 }])),
    ),
  };
  const paid = { paidUntil: vi.fn().mockResolvedValue(new Map()) };
  const service = new AdminBillingPlansService(
    plans as never,
    subscriptions as never,
    {} as never,
    billingUsage as never,
    paid as never,
  );
  return { service, plans, subscriptions, paid };
}

describe('AdminBillingPlansService', () => {
  it('payingCount: only the ones whose money has not run out; the number of subscriptions stays', async () => {
    const ctx = setup();
    ctx.plans.findAll.mockResolvedValue([plan()]);
    ctx.subscriptions.countByPlan.mockResolvedValue(
      new Map([['plan-solo', 5]]),
    );
    ctx.subscriptions.findMany.mockResolvedValue([
      subscription('paying'),
      subscription('gifted'),
      subscription('never-paid'),
    ]);
    ctx.paid.paidUntil.mockResolvedValue(
      new Map([
        ['paying', new Date('2026-07-01T00:00:00Z')],
        ['gifted', new Date('2026-06-01T00:00:00Z')],
      ]),
    );
    const [solo] = await ctx.service.findAll(NOW);
    expect(solo).toMatchObject({ subscriptions: 5, payingCount: 1 });
  });

  describe('update', () => {
    it('counts the subscriptions the new limits put over the limit', async () => {
      const ctx = setup({
        a: { staff: 5, locations: 1 },
        b: { staff: 5, locations: 1 },
        c: { staff: 1, locations: 1 },
      });
      const updated = plan({ staffLimit: 2 });
      ctx.plans.update.mockResolvedValue(updated);
      ctx.subscriptions.countByPlan.mockResolvedValue(
        new Map([['plan-solo', 3]]),
      );
      ctx.subscriptions.findManyByPlan.mockResolvedValue([
        subscription('a', { customStaffLimit: 10 }),
        subscription('b'),
        subscription('c'),
      ]);

      const result = await ctx.service.update(
        'plan-solo',
        { staffLimit: 2 },
        'admin-1',
      );

      expect(ctx.plans.update).toHaveBeenCalledWith(
        'plan-solo',
        { staffLimit: 2 },
        'admin-1',
      );
      expect(ctx.subscriptions.findManyByPlan).toHaveBeenCalledWith(
        'plan-solo',
      );
      expect(ctx.subscriptions.invalidateMany).toHaveBeenCalledWith([
        'a',
        'b',
        'c',
      ]);
      expect(result.overLimitSubscriptions).toBe(1);
      expect(result.subscriptions).toBe(3);
      expect(result.plan).toBe(updated);
    });
  });
});
