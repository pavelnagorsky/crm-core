import { PaymentsAggregatesService } from '../src/modules/payments/aggregates/services/payments-aggregates.service.js';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  CancellationInitiator,
  CancelledBy,
  OrderItemStatus,
  OrderItemType,
  OrderReturnStatus,
  OrderStatus,
  PaymentMethod,
  PaymentTrackingMode,
  PaymentType,
  Prisma,
  PrismaClient,
  ReviewStatus,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { ClientBookingStatsService } from '../src/modules/bookings/aggregates/services/client-booking-stats.service.js';
import { BookingsAggregatesService } from '../src/modules/bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientRevenueAggregatesService } from '../src/modules/bookings/aggregates/services/client-revenue-aggregates.service.js';
import { ClientStatsService } from '../src/modules/client-card/stats/services/client-stats.service.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';
import { ClientOrderStatsService } from '../src/modules/orders/aggregates/services/client-order-stats.service.js';
import { OrdersAggregatesService } from '../src/modules/orders/aggregates/services/orders-aggregates.service.js';
import { ClientReviewStatsService } from '../src/modules/reviews/services/client-review-stats.service.js';
import { StaffAccessService } from '../src/modules/staff/services/staff-access.service.js';
import { SeriesGranularity } from '../src/modules/dashboard/enums/series-granularity.enum.js';

/**
 * Statistics of the client card against a real PostgreSQL. Needs a migrated database in
 * TEST_DATABASE_URL; everything runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const now = new Date('2026-11-18T12:00:00.000Z');

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

const at = (iso: string) => new Date(iso);

describe.skipIf(!url)('ClientStatsService on PostgreSQL', () => {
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
        { timeout: 30_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  interface VisitItem {
    title: string;
    /** Price of the item: customPrice ?? chargedPrice. */
    price: number;
    discount?: number;
    custom?: boolean;
    staff?: 'anna' | 'boris';
    adjustments?: number;
  }

  interface OrderLine {
    title: string;
    productId: string;
    quantity: number;
    unitPrice: number;
    discount?: number;
    custom?: boolean;
    status?: OrderItemStatus;
    returns?: Array<{ quantity: number; status?: OrderReturnStatus }>;
  }

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'client-stats e2e' } });
    const location = (
      name: string,
      currency: string,
      extra: Partial<Prisma.LocationUncheckedCreateInput> = {},
    ) =>
      tx.location.create({
        data: {
          brandId: brand.id,
          name,
          countryCode: 'BY',
          currency,
          timezone: 'Europe/Minsk',
          paymentTrackingMode: PaymentTrackingMode.MANUAL,
          paymentTrackingSince: at('2026-01-01T00:00:00.000Z'),
          ...extra,
        },
      });
    const here = await location('here', 'BYN');
    const other = await location('other', 'EUR');
    const free = await location('free', 'BYN', {
      paymentTrackingMode: PaymentTrackingMode.DISABLED,
    });
    const closed = await location('closed', 'BYN', {
      deletedAt: at('2026-10-01T00:00:00.000Z'),
    });

    const staffOf = async (locationId: string) => ({
      anna: await tx.staff.create({
        data: { kind: 'PERSON', locationId, name: 'Anna' },
      }),
      boris: await tx.staff.create({
        data: { kind: 'PERSON', locationId, name: 'Boris' },
      }),
    });
    const staff = new Map([
      [here.id, await staffOf(here.id)],
      [other.id, await staffOf(other.id)],
      [free.id, await staffOf(free.id)],
      [closed.id, await staffOf(closed.id)],
    ]);
    const services = new Map<string, string>();
    const serviceId = async (locationId: string, title: string) => {
      const key = `${locationId}|${title}`;
      if (!services.has(key)) {
        const service = await tx.service.create({
          data: {
            performerKind: 'PERSON',
            durationMode: 'FIXED',
            locationId,
            title,
            price: 40,
            durationMinutes: 60,
          },
        });
        services.set(key, service.id);
      }
      return services.get(key)!;
    };

    let counter = 0;
    const next = () => (counter += 1);

    const client = async (name = 'Maria') => {
      const n = next();
      return tx.client.create({
        data: {
          brandId: brand.id,
          firstName: name,
          lastName: `Test ${n}`,
          phone: `+37529000${String(n).padStart(4, '0')}`,
        },
      });
    };

    const booking = async (
      clientId: string,
      locationId: string,
      status: BookingStatus,
      startAt: Date,
      items: VisitItem[],
      extra: { deletedAt?: Date; cancelledBy?: CancelledBy } = {},
    ) => {
      const endAt = new Date(startAt.getTime() + 3_600_000);
      const created = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId,
          clientId,
          startAt,
          endAt,
          status,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: `Test ${next()}`,
          deletedAt: extra.deletedAt ?? null,
          cancelledBy: extra.cancelledBy ?? null,
          // Who decided the cancellation follows the channel here, as the migration fills it.
          cancellationInitiator:
            extra.cancelledBy === undefined
              ? null
              : extra.cancelledBy === CancelledBy.CLIENT
                ? CancellationInitiator.CLIENT
                : CancellationInitiator.SALON,
        },
      });
      for (const [index, item] of items.entries()) {
        const who = staff.get(locationId)![item.staff ?? 'anna'];
        const discount = item.discount ?? 0;
        const row = await tx.bookingItem.create({
          data: {
            staffKind: 'PERSON',
            bookingId: created.id,
            locationId,
            serviceId: await serviceId(locationId, item.title),
            staffId: who.id,
            sortOrder: index,
            startAt,
            endAt,
            stage: 0,
            serviceTitle: item.title,
            serviceDuration: 60,
            basePrice: item.price + discount,
            staffPrice: item.price + discount,
            listPrice: item.price + discount,
            discountTotal: discount,
            chargedPrice: item.price + discount - discount,
            customPrice: item.custom ? item.price : null,
            staffName: who.name,
          },
        });
        for (let layer = 0; layer < (item.adjustments ?? 0); layer += 1)
          await tx.bookingItemPriceAdjustment.create({
            data: {
              bookingItemId: row.id,
              sortOrder: layer,
              kind: 'CLIENT_DISCOUNT',
              title: 'Personal discount',
              amount: -1,
            },
          });
      }
      return created;
    };

    const order = async (data: {
      locationId: string;
      clientId: string | null;
      bookingId?: string;
      status?: OrderStatus;
      occurredAt: Date;
      services?: Array<{ title: string; price: number }>;
      lines?: OrderLine[];
    }) => {
      const currency = [here, other, free, closed].find(
        (candidate) => candidate.id === data.locationId,
      )!.currency;
      const created = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: data.locationId,
          clientId: data.clientId,
          bookingId: data.bookingId ?? null,
          currency,
          status: data.status ?? OrderStatus.ACTIVE,
          occurredAt: data.occurredAt,
          createdByName: 'e2e',
        },
      });
      for (const service of data.services ?? [])
        await tx.orderItem.create({
          data: {
            orderId: created.id,
            locationId: data.locationId,
            type: OrderItemType.SERVICE,
            status: OrderItemStatus.CONFIRMED,
            title: service.title,
            quantity: 1,
            baseUnitPrice: service.price,
            listUnitPrice: service.price,
            unitPrice: service.price,
            lineSubtotal: service.price,
            lineTotal: service.price,
            occurredAt: data.occurredAt,
          },
        });
      for (const line of data.lines ?? []) {
        const discount = line.discount ?? 0;
        const total = line.unitPrice * line.quantity;
        const item = await tx.orderItem.create({
          data: {
            orderId: created.id,
            locationId: data.locationId,
            type: OrderItemType.PRODUCT,
            status: line.status ?? OrderItemStatus.CONFIRMED,
            catalogItemId: line.productId,
            title: line.title,
            unit: 'PIECE',
            quantity: line.quantity,
            baseUnitPrice: line.unitPrice,
            listUnitPrice: line.unitPrice + discount / line.quantity,
            customUnitPrice: line.custom ? line.unitPrice : null,
            unitPrice: line.unitPrice,
            lineSubtotal: total + discount,
            discountTotal: discount,
            lineTotal: total,
            occurredAt: data.occurredAt,
          },
        });
        for (const returned of line.returns ?? []) {
          const productReturn = await tx.orderReturn.create({
            data: {
              locationId: data.locationId,
              orderId: created.id,
              status: returned.status ?? OrderReturnStatus.POSTED,
              reason: 'e2e',
              occurredAt: data.occurredAt,
              idempotencyKey: `return-${next()}`,
              requestHash: 'a'.repeat(64),
              createdByName: 'e2e',
            },
          });
          await tx.orderReturnItem.create({
            data: {
              returnId: productReturn.id,
              orderItemId: item.id,
              title: line.title,
              quantity: returned.quantity,
              listUnitPrice: line.unitPrice,
              unitPrice: line.unitPrice,
              lineSubtotal: line.unitPrice * returned.quantity,
              lineTotal: line.unitPrice * returned.quantity,
            },
          });
        }
      }
      return created;
    };

    const pay = async (
      orderId: string,
      locationId: string,
      amount: number,
      occurredAt: Date,
    ) => {
      const currency = [here, other, free, closed].find(
        (candidate) => candidate.id === locationId,
      )!.currency;
      const operation = await tx.paymentOperation.create({
        data: {
          locationId,
          orderId,
          type: PaymentType.PAYMENT,
          idempotencyKey: `payment-${next()}`,
          requestHash: 'b'.repeat(64),
          createdByName: 'e2e',
        },
      });
      await tx.payment.create({
        data: {
          operationId: operation.id,
          locationId,
          orderId,
          type: PaymentType.PAYMENT,
          method: PaymentMethod.CASH,
          amount,
          currency,
          occurredAt,
          createdByName: 'e2e',
        },
      });
    };

    const review = (
      clientId: string,
      locationId: string,
      rating: number,
      status: ReviewStatus = ReviewStatus.PUBLISHED,
    ) =>
      tx.review.create({
        data: {
          locationId,
          clientId,
          rating,
          text: 'review',
          reviewedAt: at('2026-11-01T10:00:00.000Z'),
          status,
        },
      });

    const locationStats = {
      getLocale: async () => ({ timezone: 'UTC', currency: 'BYN' }),
      currenciesFor: async (ids: readonly string[]) =>
        new Map(
          (
            await tx.location.findMany({
              where: { id: { in: [...ids] } },
              select: { id: true, currency: true },
            })
          ).map((row) => [row.id, row.currency]),
        ),
    };
    const bookingStats = new ClientBookingStatsService(
      testDb(tx),
      locationStats as never,
    );
    const stats = new ClientStatsService(
      new ClientsService(
        testDb(tx),
        { emit: () => true } as never,
        {} as never,
      ),
      {
        listByBrand: (brandId: string) =>
          tx.location.findMany({
            where: { brandId, deletedAt: null },
            orderBy: { createdAt: 'asc' },
          }),
      } as never,
      bookingStats,
      new ClientOrderStatsService(
        testDb(tx),
        bookingStats,
        locationStats as never,
      ),
      new ClientReviewStatsService(testDb(tx)),
      new StaffAccessService({
        resolveOwnProfile: async () => {
          throw new ForbiddenException('An active staff profile is required');
        },
      } as never),
    );

    const withClientRead = {
      permissions: { [`G:${brand.id}`]: { client: 'read' } },
    } as never;
    const withoutClientRead = {
      permissions: { [`L:${here.id}`]: { booking: 'write' } },
    } as never;

    return {
      brand,
      here,
      other,
      free,
      closed,
      client,
      booking,
      order,
      pay,
      review,
      stats,
      withClientRead,
      withoutClientRead,
    };
  }

  it('adds a visit with its products and a separate sale, returns deducted, products once', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      const visit = await w.booking(
        client.id,
        w.here.id,
        BookingStatus.COMPLETED,
        at('2026-11-10T10:00:00.000Z'),
        [
          { title: 'Haircut', price: 60 },
          { title: 'Styling', price: 40 },
        ],
      );
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        bookingId: visit.id,
        occurredAt: at('2026-11-10T11:00:00.000Z'),
        services: [
          { title: 'Haircut', price: 60 },
          { title: 'Styling', price: 40 },
        ],
        lines: [
          {
            title: 'Shampoo',
            productId: 'product-a',
            quantity: 2,
            unitPrice: 10,
          },
        ],
      });
      // A sale of 7 x 5 = 35 with a return of 2 (10) and a voided return that does not count.
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        occurredAt: at('2026-11-12T10:00:00.000Z'),
        lines: [
          {
            title: 'Conditioner',
            productId: 'product-b',
            quantity: 7,
            unitPrice: 5,
            returns: [
              { quantity: 2 },
              { quantity: 1, status: OrderReturnStatus.VOIDED },
            ],
          },
        ],
      });

      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );

      expect(result.visits.completed).toBe(1);
      expect(result.money).toHaveLength(1);
      expect(result.money![0]).toMatchObject({
        currency: 'BYN',
        returnsCount: 1,
        discountedVisits: 0,
        discountedSales: 0,
      });
      const [byn] = result.money!;
      expect(byn.total.toFixed(2)).toBe('145.00');
      expect(byn.services.toFixed(2)).toBe('100.00');
      expect(byn.products.toFixed(2)).toBe('45.00');
      expect(byn.averageVisit?.toFixed(2)).toBe('120.00');
      expect(byn.returns.toFixed(2)).toBe('10.00');
      expect(result.locationsCount).toBe(1);

      expect(
        result.top!.products.map((item) => [item.title, item.count.toString()]),
      ).toEqual([
        ['Conditioner', '5'],
        ['Shampoo', '2'],
      ]);
      expect(
        result.top!.services.map((item) => [
          item.title,
          item.amount.toFixed(2),
        ]),
      ).toEqual([
        ['Haircut', '60.00'],
        ['Styling', '40.00'],
      ]);
      expect(result.top!.staff).toHaveLength(1);
      expect(result.top!.staff[0]).toMatchObject({
        title: 'Anna',
        currency: 'BYN',
      });
      expect(result.top!.staff[0].count.toString()).toBe('1');
      expect(result.top!.staff[0].amount.toFixed(2)).toBe('100.00');

      expect(result.monthly).toHaveLength(12);
      const november = result.monthly![11];
      expect(november.month).toBe('2026-11');
      expect(november.visits).toBe(1);
      expect(november.money[0].amount.toFixed(2)).toBe('145.00');
    });
  });

  it('counts a cancelled booking with a confirmed product as a sale exactly once', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      const cancelled = await w.booking(
        client.id,
        w.here.id,
        BookingStatus.CANCELLED,
        at('2026-11-05T10:00:00.000Z'),
        [{ title: 'Haircut', price: 60 }],
        { cancelledBy: CancelledBy.CLIENT },
      );
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        bookingId: cancelled.id,
        occurredAt: at('2026-11-05T10:30:00.000Z'),
        lines: [
          {
            title: 'Shampoo',
            productId: 'product-a',
            quantity: 3,
            unitPrice: 10,
          },
          {
            title: 'Draft only',
            productId: 'product-d',
            quantity: 1,
            unitPrice: 99,
            status: OrderItemStatus.DRAFT,
          },
        ],
      });

      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );

      expect(result.visits).toMatchObject({
        completed: 0,
        cancelled: 1,
        cancelledByClient: 1,
        cancelledByStaff: 0,
      });
      const [byn] = result.money!;
      expect(byn.total.toFixed(2)).toBe('30.00');
      expect(byn.services.toFixed(2)).toBe('0.00');
      expect(byn.products.toFixed(2)).toBe('30.00');
      expect(byn.averageVisit).toBeNull();
      expect(result.top!.products).toHaveLength(1);
      expect(result.top!.products[0].count.toString()).toBe('3');
    });
  });

  it('leaves out a voided sale, a deleted visit with its services, and a deleted location', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      // Voided sale: its lines are reversed.
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        status: OrderStatus.VOIDED,
        occurredAt: at('2026-11-06T10:00:00.000Z'),
        lines: [
          {
            title: 'Shampoo',
            productId: 'product-a',
            quantity: 1,
            unitPrice: 50,
            status: OrderItemStatus.REVERSED,
          },
        ],
      });
      // Completed but deleted: no visit, services never count; its confirmed product is a sale.
      const deleted = await w.booking(
        client.id,
        w.here.id,
        BookingStatus.COMPLETED,
        at('2026-11-07T10:00:00.000Z'),
        [{ title: 'Haircut', price: 100 }],
        { deletedAt: at('2026-11-08T10:00:00.000Z') },
      );
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        bookingId: deleted.id,
        occurredAt: at('2026-11-07T10:30:00.000Z'),
        lines: [
          { title: 'Gel', productId: 'product-c', quantity: 1, unitPrice: 15 },
        ],
      });
      // A deleted location: everything in it is outside the brand card.
      await w.booking(
        client.id,
        w.closed.id,
        BookingStatus.COMPLETED,
        at('2026-11-09T10:00:00.000Z'),
        [{ title: 'Shave', price: 70 }],
      );
      await w.order({
        locationId: w.closed.id,
        clientId: client.id,
        occurredAt: at('2026-11-09T11:00:00.000Z'),
        lines: [
          { title: 'Gel', productId: 'product-c', quantity: 1, unitPrice: 10 },
        ],
      });
      await w.review(client.id, w.closed.id, 1);

      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );

      expect(result.visits.completed).toBe(0);
      expect(result.reviews).toEqual({ count: 0, average: null });
      expect(result.money).toHaveLength(1);
      const [byn] = result.money!;
      expect(byn.total.toFixed(2)).toBe('15.00');
      expect(byn.services.toFixed(2)).toBe('0.00');
      expect(byn.products.toFixed(2)).toBe('15.00');
      expect(result.locationsCount).toBe(1);
    });
  });

  it('counts every completed visit and sale in full, whatever the payment marks', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      const visit = async (
        iso: string,
        price: number,
        paid: number | null,
        locationId = w.here.id,
      ) => {
        const created = await w.booking(
          client.id,
          locationId,
          BookingStatus.COMPLETED,
          at(iso),
          [{ title: 'Haircut', price }],
        );
        if (paid !== null) {
          const visitOrder = await w.order({
            locationId,
            clientId: client.id,
            bookingId: created.id,
            occurredAt: at(iso),
            services: [{ title: 'Haircut', price }],
          });
          await w.pay(visitOrder.id, locationId, paid, at(iso));
        }
      };
      await visit('2026-11-01T10:00:00.000Z', 80, null); // not specified: 80
      await visit('2026-11-02T10:00:00.000Z', 50, 30); // underpaid: 20
      await visit('2026-11-03T10:00:00.000Z', 40, 40); // paid
      await visit('2025-06-01T10:00:00.000Z', 60, null); // before tracking: not tracked
      await visit('2026-11-04T10:00:00.000Z', 90, null, w.free.id); // tracking disabled
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        occurredAt: at('2026-11-05T10:00:00.000Z'),
        lines: [
          { title: 'Gel', productId: 'product-c', quantity: 1, unitPrice: 25 },
        ],
      }); // not specified: 25
      const overpaid = await w.order({
        locationId: w.here.id,
        clientId: client.id,
        occurredAt: at('2026-11-06T10:00:00.000Z'),
        lines: [
          { title: 'Gel', productId: 'product-c', quantity: 1, unitPrice: 15 },
        ],
      });
      await w.pay(overpaid.id, w.here.id, 20, at('2026-11-06T10:00:00.000Z'));

      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );

      const [byn] = result.money!;
      expect(byn).not.toHaveProperty('unpaid');
      // Marked or not, everything is in the total: 80 + 50 + 40 + 60 + 90 + 25 + 15.
      expect(byn.total.toFixed(2)).toBe('360.00');
      expect(result.locationsCount).toBe(2);
    });
  });

  it('keeps currencies apart', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      await w.booking(
        client.id,
        w.here.id,
        BookingStatus.COMPLETED,
        at('2026-11-02T10:00:00.000Z'),
        [{ title: 'Haircut', price: 100 }],
      );
      await w.booking(
        client.id,
        w.other.id,
        BookingStatus.COMPLETED,
        at('2026-11-03T10:00:00.000Z'),
        [{ title: 'Haircut', price: 60 }],
      );
      await w.order({
        locationId: w.other.id,
        clientId: client.id,
        occurredAt: at('2026-11-04T10:00:00.000Z'),
        lines: [
          { title: 'Gel', productId: 'product-c', quantity: 1, unitPrice: 10 },
        ],
      });

      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );

      expect(
        result.money!.map((row) => [
          row.currency,
          row.total.toFixed(2),
          row.averageVisit?.toFixed(2),
        ]),
      ).toEqual([
        ['BYN', '100.00', '100.00'],
        ['EUR', '70.00', '60.00'],
      ]);
      expect(result.locationsCount).toBe(2);
      expect(
        result.top!.services.map((item) => [
          item.currency,
          item.amount.toFixed(2),
        ]),
      ).toEqual([
        ['BYN', '100.00'],
        ['EUR', '60.00'],
      ]);
      expect(result.monthly![11].money.map((item) => item.currency)).toEqual([
        'BYN',
        'EUR',
      ]);
    });
  });

  it('counts visits by outcome and the interval between visits', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      const visit = (
        iso: string,
        status: BookingStatus = BookingStatus.COMPLETED,
        extra: { deletedAt?: Date; cancelledBy?: CancelledBy } = {},
      ) =>
        w.booking(
          client.id,
          w.here.id,
          status,
          at(iso),
          [{ title: 'Haircut', price: 50 }],
          extra,
        );
      await visit('2026-10-01T10:00:00.000Z');
      await visit('2026-10-11T10:00:00.000Z');
      await visit('2026-10-31T10:00:00.000Z');
      await visit('2026-10-15T10:00:00.000Z', BookingStatus.NO_SHOW);
      await visit('2026-10-16T10:00:00.000Z', BookingStatus.CANCELLED, {
        cancelledBy: CancelledBy.STAFF,
      });
      await visit('2026-10-17T10:00:00.000Z', BookingStatus.COMPLETED, {
        deletedAt: at('2026-10-18T10:00:00.000Z'),
      });

      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );

      expect(result.visits).toEqual({
        completed: 3,
        cancelled: 1,
        cancelledByClient: 0,
        cancelledByStaff: 1,
        noShows: 1,
        noShowPercent: 25,
        firstAt: at('2026-10-01T10:00:00.000Z'),
        lastAt: at('2026-10-31T10:00:00.000Z'),
        averageIntervalDays: 15,
      });
    });
  });

  it('gives no interval or percent to a client without visits', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );
      expect(result.visits).toMatchObject({
        completed: 0,
        noShowPercent: null,
        firstAt: null,
        lastAt: null,
        averageIntervalDays: null,
      });
      expect(result.money).toEqual([]);
      expect(result.monthly).toHaveLength(12);
      expect(result.top).toEqual({ services: [], staff: [], products: [] });
      expect(result.nextBooking).toBeNull();
      expect(result.locationsCount).toBe(0);
    });
  });

  it('cuts the months by the timezone of the request', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      // 21:30 UTC on October 31 is already November in Minsk (UTC+3).
      await w.booking(
        client.id,
        w.here.id,
        BookingStatus.COMPLETED,
        at('2026-10-31T21:30:00.000Z'),
        [{ title: 'Haircut', price: 50 }],
      );

      const minsk = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );
      const utc = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        'UTC',
        now,
      );

      expect(minsk.monthly!.map((month) => month.month).at(-1)).toBe('2026-11');
      expect(minsk.monthly![10]).toMatchObject({ month: '2026-10', visits: 0 });
      expect(minsk.monthly![11]).toMatchObject({ month: '2026-11', visits: 1 });
      expect(utc.monthly![10]).toMatchObject({ month: '2026-10', visits: 1 });
      expect(utc.monthly![11]).toMatchObject({ month: '2026-11', visits: 0 });
    });
  });

  it('hides money, months, tops and the booking total without client:read', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      await w.booking(
        client.id,
        w.here.id,
        BookingStatus.COMPLETED,
        at('2026-11-02T10:00:00.000Z'),
        [{ title: 'Haircut', price: 50 }],
      );
      await w.booking(
        client.id,
        w.here.id,
        BookingStatus.CANCELLED,
        at('2026-11-19T10:00:00.000Z'),
        [{ title: 'Haircut', price: 10 }],
      );
      const upcoming = await w.booking(
        client.id,
        w.here.id,
        BookingStatus.CONFIRMED,
        at('2026-11-20T10:00:00.000Z'),
        [
          { title: 'Haircut', price: 30, staff: 'boris' },
          { title: 'Styling', price: 15, custom: true, discount: 5 },
        ],
      );
      await w.booking(
        client.id,
        w.here.id,
        BookingStatus.PENDING,
        at('2026-11-25T10:00:00.000Z'),
        [{ title: 'Haircut', price: 30 }],
      );
      await w.review(client.id, w.here.id, 5);
      await w.review(client.id, w.here.id, 4);
      await w.review(client.id, w.here.id, 1, ReviewStatus.HIDDEN);

      const read = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );
      const blind = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withoutClientRead,
        undefined,
        now,
      );

      expect(read.money).not.toBeNull();
      expect(read.nextBooking).toMatchObject({
        id: upcoming.id,
        locationName: 'here',
        timezone: 'Europe/Minsk',
        services: ['Haircut', 'Styling'],
        staff: ['Boris', 'Anna'],
        currency: 'BYN',
        canOpen: false,
      });
      expect(read.nextBooking!.total!.toFixed(2)).toBe('45.00');
      expect(read.reviews).toEqual({ count: 2, average: 4.5 });

      expect(blind.money).toBeNull();
      expect(blind.monthly).toBeNull();
      expect(blind.top).toBeNull();
      expect(blind.nextBooking).toMatchObject({ id: upcoming.id, total: null });
      expect(blind.visits.completed).toBe(1);
      expect(blind.reviews).toEqual({ count: 2, average: 4.5 });
    });
  });

  it('may open the next booking with booking:read in its location', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      await w.booking(
        client.id,
        w.here.id,
        BookingStatus.CONFIRMED,
        at('2026-11-20T10:00:00.000Z'),
        [{ title: 'Haircut', price: 30 }],
      );
      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        {
          permissions: {
            [`G:${w.brand.id}`]: { client: 'read' },
            [`L:${w.here.id}`]: { booking: 'read' },
          },
        } as never,
        undefined,
        now,
      );
      expect(result.nextBooking?.canOpen).toBe(true);
    });
  });

  it('counts discounts of lines without their own price once per line, however many layers', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      const visit = await w.booking(
        client.id,
        w.here.id,
        BookingStatus.COMPLETED,
        at('2026-11-10T10:00:00.000Z'),
        [
          { title: 'Haircut', price: 90, discount: 10, adjustments: 3 },
          { title: 'Styling', price: 50, discount: 5, custom: true },
        ],
      );
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        bookingId: visit.id,
        occurredAt: at('2026-11-10T11:00:00.000Z'),
        lines: [
          {
            title: 'Shampoo',
            productId: 'product-a',
            quantity: 1,
            unitPrice: 24,
            discount: 6,
            returns: [{ quantity: 1 }],
          },
          {
            title: 'Gel',
            productId: 'product-c',
            quantity: 1,
            unitPrice: 20,
            discount: 4,
            custom: true,
          },
        ],
      });
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        occurredAt: at('2026-11-11T10:00:00.000Z'),
        lines: [
          {
            title: 'Gel',
            productId: 'product-c',
            quantity: 3,
            unitPrice: 10,
            discount: 3,
            returns: [{ quantity: 1 }, { quantity: 1 }],
          },
        ],
      });

      const result = await w.stats.getStats(
        w.brand.id,
        client.id,
        w.withClientRead,
        undefined,
        now,
      );

      const [byn] = result.money!;
      // 10 (item) + 6 (product line) + 3 (sale line); own-price lines and returns do not count.
      expect(byn.discounts.toFixed(2)).toBe('19.00');
      expect(byn.discountedVisits).toBe(1);
      expect(byn.discountedSales).toBe(1);
      // Services 90 + 50; products: visit (24 + 20) - 24, sale 30 - 20.
      expect(byn.services.toFixed(2)).toBe('140.00');
      expect(byn.products.toFixed(2)).toBe('30.00');
      expect(byn.returns.toFixed(2)).toBe('44.00');
      expect(byn.returnsCount).toBe(2);
    });
  });

  it('answers 404 for a client of another brand', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const stranger = await tx.brand.create({ data: { name: 'stranger' } });
      const foreign = await tx.client.create({
        data: {
          brandId: stranger.id,
          firstName: 'Foreign',
          lastName: 'Client',
          phone: '+375290099999',
        },
      });
      await expect(
        w.stats.getStats(
          w.brand.id,
          foreign.id,
          w.withClientRead,
          undefined,
          now,
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  it('subtracts posted returns from the revenue per client of the analytics', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const client = await w.client();
      await w.order({
        locationId: w.here.id,
        clientId: client.id,
        occurredAt: at('2026-11-12T10:00:00.000Z'),
        lines: [
          {
            title: 'Conditioner',
            productId: 'product-b',
            quantity: 7,
            unitPrice: 5,
            returns: [
              { quantity: 2 },
              { quantity: 1, status: OrderReturnStatus.VOIDED },
            ],
          },
        ],
      });
      const aggregates = new OrdersAggregatesService(
        testDb(tx),
        new BookingsAggregatesService(testDb(tx)),
        new ClientRevenueAggregatesService(testDb(tx)),
        new PaymentsAggregatesService(testDb(tx)),
      );
      const range = {
        locationIds: [w.here.id],
        from: at('2026-11-01T00:00:00.000Z'),
        to: at('2026-12-01T00:00:00.000Z'),
      };

      const totals = await aggregates.clientRevenue(range);
      expect(totals.revenue.toFixed(2)).toBe('25.00');
      expect(totals.activeClients).toBe(1);

      const series = await aggregates.clientRevenueSeries({
        ...range,
        granularity: SeriesGranularity.MONTH,
        timezone: 'UTC',
      });
      expect(series.map((bucket) => bucket.revenue.toFixed(2))).toEqual([
        '25.00',
      ]);
    });
  });
});
