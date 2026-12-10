import { Prisma } from '@prisma/client';
import { DatabaseService } from '../../../../database/database.service.js';
import { SeriesGranularity } from '../../../dashboard/enums/series-granularity.enum.js';
import { BookingsAggregatesService } from '../../../bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientRevenueAggregatesService } from '../../../bookings/aggregates/services/client-revenue-aggregates.service.js';
import { OrdersAggregatesService } from './orders-aggregates.service.js';

describe('OrdersAggregatesService', () => {
  const db = { $queryRaw: vi.fn() };
  const bookings = {
    completedBookingExists: vi
      .fn()
      .mockReturnValue(Prisma.sql`EXISTS (SELECT 1)`),
    clientRevenueClientIdsSql: vi.fn(),
    clientRevenueClientsByBucketSql: vi.fn(),
  };
  const service = new OrdersAggregatesService(
    db as unknown as DatabaseService,
    bookings as unknown as BookingsAggregatesService,
    bookings as unknown as ClientRevenueAggregatesService,
    {} as never,
  );

  beforeEach(() => vi.clearAllMocks());

  const from = new Date('2026-10-01T00:00:00.000Z');
  const to = new Date('2026-10-02T00:00:00.000Z');
  const lastQuery = () => db.$queryRaw.mock.calls[0][0] as Prisma.Sql;

  /** The one «sold» rule (sold-product-line.sql.ts) every product report must use. */
  function expectSoldRule(query: Prisma.Sql, alias = 'i'): void {
    expect(query.sql).toContain(`${alias}."locationId" IN (`);
    expect(query.sql).toContain(`${alias}."type"::text = 'PRODUCT'`);
    expect(query.sql).toContain(`${alias}."status"::text = 'CONFIRMED'`);
    // Fully returned lines are no sale; returns come off the line.
    expect(query.sql).toContain(`${alias}."quantity" > COALESCE((`);
    expect(query.sql).toContain('FROM "OrderReturnItem" ri');
    expect(query.sql).toContain("rt.\"status\"::text = 'POSTED'");
    // Products of a deleted visit are not counted.
    expect(query.sql).toContain('deleted_visit."deletedAt" IS NOT NULL');
    expect(query.sql).not.toContain('SUM(i."lineTotal")');
  }

  it('product sales snapshot: sold lines of the range with the filters', async () => {
    db.$queryRaw.mockResolvedValue([
      { revenue: '42.50', standaloneOrderCount: 2n, extraLinkedBookingCount: 1n },
    ]);
    const result = await service.productSalesSnapshot({
      locationIds: ['location-1'],
      from,
      to,
      staffId: 'staff-1',
      catalogItemId: 'product-1',
      categoryId: 'category-1',
    });
    const query = lastQuery();
    expectSoldRule(query);
    expect(query.sql).toContain('i."categoryId"');
    expect(query.sql).toContain('COUNT(DISTINCT o."bookingId")');
    expect(query.sql).toContain('EXISTS (SELECT 1)');
    expect(query.values).toEqual(
      expect.arrayContaining(['location-1', 'staff-1', 'product-1', 'category-1']),
    );
    expect(result.revenue.toFixed(2)).toBe('42.50');
    expect(result.standaloneOrderCount).toBe(2);
    expect(result.extraLinkedBookingCount).toBe(1);
  });

  it('product KPI snapshot: net revenue, profit net of returned cost, prior sales by the same rule', async () => {
    db.$queryRaw.mockResolvedValue([
      { revenue: '120.00', grossProfit: '45.50', buyerCount: 3n, repeatBuyerCount: 2n },
    ]);
    const result = await service.productSalesKpiSnapshot({
      locationIds: ['location-1', 'location-2'],
      from,
      to,
      staffId: 'staff-1',
    });
    const query = lastQuery();
    expectSoldRule(query);
    expectSoldRule(query, 'pi');
    expect(query.sql).toContain('SUM(COALESCE(ri."lineCostSnapshot", 0))');
    expect(query.sql).toContain('po."clientId" = o."clientId"');
    expect(query.sql).toContain('pi."occurredAt" < i."occurredAt"');
    expect(query.values.filter((value) => value === 'location-2')).toHaveLength(2);
    expect(result.grossProfit.toFixed(2)).toBe('45.50');
    expect(result.repeatBuyerCount).toBe(2);
  });

  it.each([
    ['productRevenue', {}],
    ['productSalesSeries', { granularity: SeriesGranularity.DAY, timezone: 'UTC' }],
    ['productSalesKpiSeries', { granularity: SeriesGranularity.DAY, timezone: 'UTC' }],
    ['productSalesByStaff', {}],
    ['clientRevenue', {}],
    ['clientRevenueSeries', { granularity: SeriesGranularity.DAY, timezone: 'UTC' }],
  ] as const)('%s uses the sold rule', async (operation, extra) => {
    db.$queryRaw.mockResolvedValue([]);
    bookings.clientRevenueClientIdsSql.mockReturnValue(Prisma.sql`SELECT NULL`);
    bookings.clientRevenueClientsByBucketSql.mockReturnValue(Prisma.sql`SELECT NULL`);
    await (service[operation] as (range: object) => Promise<unknown>)({
      locationIds: ['location-1'],
      from,
      to,
      ...extra,
    });
    expectSoldRule(lastQuery());
  });

  it('returns nothing without querying for an empty location scope', async () => {
    const empty = { locationIds: [], from, to };
    expect((await service.productRevenue(empty)).isZero()).toBe(true);
    expect((await service.productSalesKpiSnapshot(empty)).buyerCount).toBe(0);
    expect((await service.productSalesSnapshot(empty)).standaloneOrderCount).toBe(0);
    await expect(service.clientRevenue(empty)).resolves.toEqual({
      revenue: expect.anything(),
      activeClients: 0,
      sharedClients: 0,
    });
    expect(db.$queryRaw).not.toHaveBeenCalled();
  });
});
