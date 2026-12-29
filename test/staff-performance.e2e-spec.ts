import { PaymentsAggregatesService } from '../src/modules/payments/aggregates/services/payments-aggregates.service.js';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  OrderItemStatus,
  OrderItemType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { BookingsAggregatesService } from '../src/modules/bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientRevenueAggregatesService } from '../src/modules/bookings/aggregates/services/client-revenue-aggregates.service.js';
import { SeriesGranularity } from '../src/modules/dashboard/enums/series-granularity.enum.js';
import { AnalyticsRevenueService } from '../src/modules/dashboard/services/analytics-revenue.service.js';
import { LoyaltyAnalyticsService } from '../src/modules/loyalty/services/loyalty-analytics.service.js';
import { OrdersAggregatesService } from '../src/modules/orders/aggregates/services/orders-aggregates.service.js';
import { StaffPerformanceService } from '../src/modules/staff-insights/services/staff-performance.service.js';
import { MoneyUtils } from '../src/shared/money/money.utils.js';

/**
 * Staff metrics (R9 of the cabinet redesign) on PostgreSQL: revenue is the member's services in
 * completed visits plus the products the member sold; a repeat client had a completed visit
 * with the member before the period; rows plus the revenue without staff add up to the
 * analytics revenue of the location. Runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');

describe.skipIf(!url)('staff performance on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  afterAll(() => db.$disconnect());

  async function inRolledBackTransaction(
    run: (tx: Prisma.TransactionClient) => Promise<void>,
  ): Promise<void> {
    await db
      .$transaction(
        async (tx) => {
          await run(tx);
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({
      data: { name: 'staff-performance e2e' },
    });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'UTC',
      },
    });
    const service = await tx.service.create({
      data: {
        performerKind: 'PERSON',
        durationMode: 'FIXED',
        locationId: location.id,
        title: 'Стрижка',
        price: 40,
        durationMinutes: 60,
      },
    });
    const anna = await tx.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Anna' },
    });
    const olga = await tx.staff.create({
      data: { kind: 'PERSON', locationId: location.id, name: 'Olga' },
    });
    let n = 0;
    const client = (name: string) =>
      tx.client.create({
        data: {
          brandId: brand.id,
          firstName: name,
          lastName: 'Test',
          phone: `+37529000${String(4100 + (n += 1))}`,
        },
      });
    const visit = async (
      clientId: string,
      status: BookingStatus,
      startAt: Date,
      items: Array<{ staff: { id: string; name: string }; price: number }>,
    ) => {
      const endAt = new Date(startAt.getTime() + 3_600_000);
      const booking = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId,
          startAt,
          endAt,
          status,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Client',
          clientLastName: 'Test',
        },
      });
      for (const [index, item] of items.entries())
        await tx.bookingItem.create({
          data: {
            staffKind: 'PERSON',
            bookingId: booking.id,
            locationId: location.id,
            serviceId: service.id,
            staffId: item.staff.id,
            sortOrder: index,
            startAt,
            endAt,
            stage: 0,
            serviceTitle: 'Стрижка',
            serviceDuration: 60,
            basePrice: item.price,
            staffPrice: item.price,
            listPrice: item.price,
            discountTotal: 0,
            chargedPrice: item.price,
            staffName: item.staff.name,
          },
        });
    };
    const sale = async (
      clientId: string,
      occurredAt: Date,
      lines: Array<{
        seller: { id: string; name: string } | null;
        total: number;
      }>,
    ) => {
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId,
          currency: 'BYN',
          occurredAt,
          createdByName: 'e2e',
        },
      });
      for (const line of lines)
        await tx.orderItem.create({
          data: {
            orderId: order.id,
            locationId: location.id,
            type: OrderItemType.PRODUCT,
            status: OrderItemStatus.CONFIRMED,
            title: 'Шампунь',
            quantity: 1,
            baseUnitPrice: line.total,
            listUnitPrice: line.total,
            unitPrice: line.total,
            lineSubtotal: line.total,
            lineTotal: line.total,
            lineCostSnapshot: 1,
            sellerStaffId: line.seller?.id ?? null,
            sellerName: line.seller?.name ?? null,
            confirmedAt: occurredAt,
            occurredAt,
          },
        });
    };

    const maria = await client('Maria');
    const olya = await client('Olya');
    // Before the period: Maria with Anna, and Olya with Anna (not with Olga).
    await visit(
      maria.id,
      BookingStatus.COMPLETED,
      new Date('2030-02-10T10:00:00Z'),
      [{ staff: anna, price: 40 }],
    );
    await visit(
      olya.id,
      BookingStatus.COMPLETED,
      new Date('2030-02-12T10:00:00Z'),
      [{ staff: anna, price: 40 }],
    );
    // A cancelled visit before the period does not make Maria a repeat client of Olga.
    await visit(
      maria.id,
      BookingStatus.CANCELLED,
      new Date('2030-02-14T10:00:00Z'),
      [{ staff: olga, price: 40 }],
    );
    // March 2030.
    await visit(
      maria.id,
      BookingStatus.COMPLETED,
      new Date('2030-03-05T10:00:00Z'),
      [{ staff: anna, price: 100 }],
    );
    await visit(
      olya.id,
      BookingStatus.COMPLETED,
      new Date('2030-03-06T10:00:00Z'),
      [
        { staff: anna, price: 50 },
        { staff: olga, price: 30 },
      ],
    );
    await visit(
      maria.id,
      BookingStatus.COMPLETED,
      new Date('2030-03-07T10:00:00Z'),
      [{ staff: olga, price: 25 }],
    );
    await visit(
      maria.id,
      BookingStatus.CANCELLED,
      new Date('2030-03-08T10:00:00Z'),
      [{ staff: anna, price: 70 }],
    );
    await visit(
      olya.id,
      BookingStatus.NO_SHOW,
      new Date('2030-03-09T10:00:00Z'),
      [{ staff: olga, price: 70 }],
    );
    await sale(maria.id, new Date('2030-03-10T10:00:00Z'), [
      { seller: olga, total: 20 },
      { seller: null, total: 10 },
    ]);
    // February sales of Anna for the comparison.
    await sale(olya.id, new Date('2030-02-20T10:00:00Z'), [
      { seller: anna, total: 15 },
    ]);

    const bookings = new BookingsAggregatesService(testDb(tx));
    const orders = new OrdersAggregatesService(
      testDb(tx),
      bookings,
      new ClientRevenueAggregatesService(testDb(tx)),
      new PaymentsAggregatesService(testDb(tx)),
    );
    const loyaltyAnalytics = new LoyaltyAnalyticsService(testDb(tx));
    const loyalty = {
      loyaltyRevenue: (range: { locationId: string; from: Date; to: Date }) =>
        loyaltyAnalytics.revenue(range),
      loyaltyRevenueByType: (range: {
        locationId: string;
        from: Date;
        to: Date;
      }) => loyaltyAnalytics.revenueByType(range),
    };
    const locations = {
      getLocale: () => Promise.resolve({ timezone: 'UTC', currency: 'BYN' }),
    };
    return {
      location,
      anna,
      olga,
      performance: new StaffPerformanceService(
        locations as never,
        bookings,
        orders,
        loyalty as never,
      ),
      revenue: new AnalyticsRevenueService(bookings, orders, loyalty as never),
    };
  }

  it('counts visits, clients, repeat clients and revenue of each member', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const result = await w.performance.get(w.location.id, {
        from: '2030-03-01',
        to: '2030-03-31',
        compare: true,
      });
      const row = (id: string) =>
        result.rows.find((candidate) => candidate.staffId === id)!;

      expect(row(w.anna.id).current).toMatchObject({
        visits: 2,
        clients: 2,
        repeatClients: 2,
        repeatClientsPercent: 100,
      });
      expect(row(w.anna.id).current.revenue.toFixed(2)).toBe('150.00');

      // Olga: one visit each from Maria and Olya, nobody visited her before; her product sale.
      expect(row(w.olga.id).current).toMatchObject({
        visits: 2,
        clients: 2,
        repeatClients: 0,
        repeatClientsPercent: 0,
      });
      expect(row(w.olga.id).current.revenue.toFixed(2)).toBe('75.00');

      // February (the 28 days right before March): Anna's two visits and her product sale.
      expect(row(w.anna.id).previous).toMatchObject({
        visits: 2,
        clients: 2,
        repeatClients: 0,
      });
      expect(row(w.anna.id).previous?.revenue.toFixed(2)).toBe('95.00');
    });
  });

  it('rows and the revenue without staff add up to the analytics revenue', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const result = await w.performance.get(w.location.id, {
        from: '2030-03-01',
        to: '2030-03-31',
        compare: false,
      });
      const analytics = await w.revenue.forRange({
        locationId: w.location.id,
        from: new Date('2030-03-01T00:00:00Z'),
        to: new Date('2030-04-01T00:00:00Z'),
        granularity: SeriesGranularity.MONTH,
        timezone: 'UTC',
      });
      const rows = result.rows.reduce(
        (sum, row) => sum.plus(row.current.revenue),
        MoneyUtils.decimal(0),
      );
      expect(result.withoutStaffRevenue?.toFixed(2)).toBe('10.00');
      expect(rows.plus(result.withoutStaffRevenue!).toFixed(2)).toBe(
        analytics.total.toFixed(2),
      );
      expect(analytics.total.toFixed(2)).toBe('235.00');
    });
  });
});
