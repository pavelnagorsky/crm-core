import { OrderDirection } from '../../../../shared/enums/order-direction.enum.js';
import { AdminSubscriptionOrderBy } from '../../enums/admin-subscription-order-by.enum.js';
import { AdminSubscriptionsRequestDto } from '../../dto/admin-subscriptions-request.dto.js';
import { SubscriptionState } from '../../enums/subscription-state.enum.js';
import { SubscriptionWithPlan } from '../../interfaces/subscription-with-plan.interface.js';
import { SubscriptionAssessmentService } from '../../usage/services/subscription-assessment.service.js';
import { SubscriptionAccessService } from '../../subscriptions/services/subscription-access.service.js';
import {
  NOW,
  SETTINGS,
  SOLO,
  subscription,
} from '../../testing/admin-billing.fixtures.js';
import { AdminSubscriptionAssessor } from './admin-subscription-assessor.service.js';
import { AdminSubscriptionFilter } from './admin-subscription-filter.service.js';
import { AdminSubscriptionsQueryService } from './admin-subscriptions-query.service.js';

const ACTIVE = {};
const EXPIRED = {
  paidUntil: new Date('2026-05-01T00:00:00Z'),
  accessEndsAt: new Date('2026-05-01T00:00:00Z'),
};
const TRIAL = { trialEndsAt: new Date('2026-06-30T00:00:00Z') };

function request(
  overrides: Partial<AdminSubscriptionsRequestDto> = {},
): AdminSubscriptionsRequestDto {
  return {
    page: 1,
    pageSize: 25,
    ...overrides,
  } as AdminSubscriptionsRequestDto;
}

/** The query service with the real filter and assessor over mocked data services. */
function setup(
  rows: SubscriptionWithPlan[] = [],
  usage: Record<string, { staff: number; locations: number }> = {},
) {
  const search = vi
    .fn()
    .mockResolvedValue({ items: rows, totalItems: rows.length });
  const subscriptions = { search, searchByUrgency: vi.fn(search) };
  const payments = {
    findPending: vi.fn().mockResolvedValue([]),
  };
  const plans = { findAllCached: vi.fn().mockResolvedValue([SOLO]) };
  const settings = { get: vi.fn().mockResolvedValue(SETTINGS) };
  const access = new SubscriptionAccessService(
    {} as never,
    settings as never,
    plans as never,
    {} as never,
    {} as never,
  );
  const billingUsage = {
    usageByBrands: vi.fn(
      async (ids: string[]) =>
        new Map(ids.map((id) => [id, usage[id] ?? { staff: 1, locations: 1 }])),
    ),
  };
  const brands = {
    search: vi.fn().mockResolvedValue([]),
    findMany: vi.fn(async (ids: string[]) =>
      ids.map((id) => ({ id, name: `Brand ${id}`, deletedAt: null })),
    ),
  };
  const accessService = {
    findBrandIdsOwnedBy: vi.fn().mockResolvedValue([]),
    findOwnerIdsByBrands: vi.fn().mockResolvedValue(new Map()),
  };
  const users = {
    findIdsByContact: vi.fn().mockResolvedValue([]),
    contacts: vi.fn().mockResolvedValue([]),
  };
  const filter = new AdminSubscriptionFilter(
    brands as never,
    users as never,
    accessService as never,
    { findBrandIdsByPhone: vi.fn().mockResolvedValue([]) } as never,
  );
  const assessment = new SubscriptionAssessmentService(
    access,
    billingUsage as never,
  );
  const assessor = new AdminSubscriptionAssessor(
    payments as never,
    settings as never,
    assessment,
    brands as never,
    accessService as never,
    users as never,
  );
  const service = new AdminSubscriptionsQueryService(
    subscriptions as never,
    payments as never,
    {} as never,
    plans as never,
    settings as never,
    filter,
    assessor,
    assessment,
    { working: async () => [], card: async () => null } as never,
  );
  return { service, subscriptions, brands, users, accessService };
}

describe('AdminSubscriptionsQueryService', () => {
  describe('search', () => {
    it('returns nothing without querying subscriptions when the search matches no brand', async () => {
      const ctx = setup([subscription('brand-1')]);

      const result = await ctx.service.search(
        request({ search: 'nobody' }),
        NOW,
      );

      expect(result).toEqual({ items: [], totalItems: 0 });
      expect(ctx.brands.search).toHaveBeenCalledWith('nobody');
      expect(ctx.users.findIdsByContact).toHaveBeenCalledWith('nobody');
      expect(ctx.subscriptions.searchByUrgency).not.toHaveBeenCalled();
    });

    it('searches by the business and by its owner together', async () => {
      const ctx = setup([subscription('brand-1')]);
      ctx.brands.search.mockResolvedValue(['brand-1']);
      ctx.users.findIdsByContact.mockResolvedValue(['user-9']);
      ctx.accessService.findBrandIdsOwnedBy.mockResolvedValue([
        'brand-2',
        'brand-1',
      ]);

      await ctx.service.search(request({ search: 'x' }), NOW);

      expect(ctx.accessService.findBrandIdsOwnedBy).toHaveBeenCalledWith([
        'user-9',
      ]);
      expect(ctx.subscriptions.searchByUrgency.mock.calls[0][0]).toEqual({
        AND: [{ brandId: { in: ['brand-1', 'brand-2'] } }],
      });
    });

    it.each([
      [true, { customPlanRequestedAt: { not: null } }],
      [false, { customPlanRequestedAt: null }],
    ])(
      'filters by an open «Сеть» request in SQL: customPlanRequested=%s',
      async (customPlanRequested, where) => {
        const ctx = setup([subscription('brand-1')]);

        await ctx.service.search(request({ customPlanRequested }), NOW);

        expect(ctx.subscriptions.searchByUrgency.mock.calls[0][0]).toEqual({
          AND: [where],
        });
        expect(ctx.subscriptions.searchByUrgency.mock.calls[0][2]).toEqual({
          skip: 0,
          take: 25,
        });
      },
    );

    it('keeps the order that was asked for', async () => {
      const ctx = setup([subscription('brand-1')]);
      await ctx.service.search(
        request({
          orderBy: AdminSubscriptionOrderBy.CREATED_AT,
          orderDirection: OrderDirection.ASC,
        }),
        NOW,
      );
      expect(ctx.subscriptions.search.mock.calls[0].slice(1, 3)).toEqual([
        { createdAt: 'asc' },
        'asc',
      ]);
    });

    it('«Есть заявка» finds the requests for the plan and for the AI', async () => {
      const ctx = setup([subscription('brand-1')]);
      await ctx.service.search(request({ awaitsManager: true }), NOW);
      expect(ctx.subscriptions.searchByUrgency.mock.calls[0][0]).toEqual({
        AND: [{ payments: { some: { status: 'PENDING', source: 'MANUAL' } } }],
      });
    });

    it('pages in SQL when no computed filter is set', async () => {
      const ctx = setup([subscription('brand-1')]);

      await ctx.service.search(request({ page: 3, pageSize: 10 }), NOW);

      expect(ctx.subscriptions.searchByUrgency.mock.calls[0][2]).toEqual({
        skip: 20,
        take: 10,
      });
    });

    it('filters by state in memory with the matched total and the page', async () => {
      const ctx = setup([
        subscription('a', ACTIVE),
        subscription('b', EXPIRED),
        subscription('c', EXPIRED),
        subscription('d', TRIAL),
        subscription('e', EXPIRED),
      ]);

      const result = await ctx.service.search(
        request({ page: 2, pageSize: 2, state: [SubscriptionState.EXPIRED] }),
        NOW,
      );

      expect(ctx.subscriptions.searchByUrgency.mock.calls[0][2]).toEqual({});
      expect(result.totalItems).toBe(3);
      expect(result.items.map((i) => i.subscription.brandId)).toEqual(['e']);
      expect(result.items[0].view.state).toBe(SubscriptionState.EXPIRED);
    });

    it('filters by overLimit in memory; a trial is never over the limit', async () => {
      const rows = [
        subscription('a', ACTIVE),
        subscription('b', ACTIVE),
        subscription('c', TRIAL),
        subscription('d', ACTIVE),
      ];
      const usage = {
        a: { staff: 5, locations: 1 },
        c: { staff: 5, locations: 1 },
        d: { staff: 5, locations: 1 },
      };

      const over = await setup(rows, usage).service.search(
        request({ page: 1, pageSize: 1, overLimit: true }),
        NOW,
      );
      expect(over.totalItems).toBe(2);
      expect(over.items.map((i) => i.subscription.brandId)).toEqual(['a']);

      const within = await setup(rows, usage).service.search(
        request({ overLimit: false }),
        NOW,
      );
      expect(within.totalItems).toBe(2);
      expect(within.items.map((i) => i.subscription.brandId)).toEqual([
        'b',
        'c',
      ]);
    });

    it('pages the matches of a computed filter', async () => {
      const ctx = setup([
        subscription('a', EXPIRED),
        subscription('b', EXPIRED),
      ]);

      const result = await ctx.service.search(
        request({
          pageSize: 1,
          state: [SubscriptionState.EXPIRED],
        }),
        NOW,
      );

      expect(result.items).toHaveLength(1);
      expect(result.totalItems).toBe(2);
    });
  });
});
