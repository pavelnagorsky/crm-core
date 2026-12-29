import { NotFoundException } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  BusinessRole,
  OrderItemStatus,
  OrderItemType,
  OrderReturnStatus,
  OrderStatus,
  PaymentMethod,
  PaymentType,
  Prisma,
  PrismaClient,
  ProductUnit,
  UserRole,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { BookingStatus as BookingStatusEnum } from '../src/modules/bookings/enums/booking-status.enum.js';
import { BookingVisitsService } from '../src/modules/bookings/visits/services/booking-visits.service.js';
import { BookingPaymentReadService } from '../src/modules/bookings/services/read/booking-payment-read.service.js';
import { ClientBookingHistoryService } from '../src/modules/bookings/services/read/client-booking-history.service.js';
import { ClientBookingHistoryRequestDto } from '../src/modules/client-card/history/dto/client-booking-history-request.dto.js';
import { ClientHistoryRequestDto } from '../src/modules/client-card/history/dto/client-history-request.dto.js';
import { ClientHistoryAccessService } from '../src/modules/client-card/history/services/client-history-access.service.js';
import { ClientHistoryService } from '../src/modules/client-card/history/services/client-history.service.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';
import { OrderPaymentsFacade } from '../src/modules/orders/order-payments.facade.js';
import { ClientOrderHistoryService } from '../src/modules/orders/services/client-order-history.service.js';
import { OrderPaymentTrackingService } from '../src/modules/orders/services/order-payment-tracking.service.js';
import { OrderPersistenceService } from '../src/modules/orders/services/order-persistence.service.js';
import { ClientPaymentHistoryService } from '../src/modules/payments/services/client-payment-history.service.js';
import { PaymentReadService } from '../src/modules/payments/services/payment-read.service.js';
import { authorizeTestToken } from '../src/modules/auth/testing/factories/token-payload.factory.js';
import { ClientHistoryOrderBy } from '../src/shared/client-history/enums/client-history-order-by.enum.js';
import { OrderDirection } from '../src/shared/enums/order-direction.enum.js';

/**
 * The client card history against a real PostgreSQL. Needs a migrated database in
 * TEST_DATABASE_URL; everything runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const now = new Date('2026-11-18T12:00:00.000Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

describe.skipIf(!url)('Client card history on PostgreSQL', () => {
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

  async function seed(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'history e2e' } });
    const foreignBrand = await tx.brand.create({
      data: { name: 'history e2e foreign' },
    });
    const location = (
      brandId: string,
      name: string,
      currency: string,
      timezone: string,
      deletedAt: Date | null = null,
    ) =>
      tx.location.create({
        data: {
          brandId,
          name,
          countryCode: 'BY',
          currency,
          timezone,
          deletedAt,
          paymentTrackingSince: daysAgo(100),
        },
      });
    // Created in this order: `here` is the first location of the brand.
    const here = await location(brand.id, 'here', 'BYN', 'Europe/Minsk');
    const other = await location(brand.id, 'other', 'USD', 'America/New_York');
    const closed = await location(
      brand.id,
      'closed',
      'BYN',
      'Europe/Minsk',
      daysAgo(30),
    );
    const foreign = await location(
      foreignBrand.id,
      'foreign',
      'BYN',
      'Europe/Minsk',
    );

    const user = await tx.user.create({
      data: { email: 'anna-e2e@example.test' },
    });
    const anna = await tx.staff.create({
      data: {
        kind: 'PERSON',
        locationId: here.id,
        name: 'Anna',
        userId: user.id,
      },
    });
    const boris = await tx.staff.create({
      data: { kind: 'PERSON', locationId: here.id, name: 'Boris' },
    });
    const xenia = await tx.staff.create({
      data: { kind: 'PERSON', locationId: other.id, name: 'Xenia' },
    });
    const yan = await tx.staff.create({
      data: { kind: 'PERSON', locationId: closed.id, name: 'Yan' },
    });
    const zoe = await tx.staff.create({
      data: { kind: 'PERSON', locationId: foreign.id, name: 'Zoe' },
    });
    const service = async (locationId: string) =>
      (
        await tx.service.create({
          data: {
            performerKind: 'PERSON',
            durationMode: 'FIXED',
            locationId,
            title: 'Haircut',
            price: 40,
            durationMinutes: 60,
          },
        })
      ).id;
    const services = new Map<string, string>([
      [here.id, await service(here.id)],
      [other.id, await service(other.id)],
      [closed.id, await service(closed.id)],
      [foreign.id, await service(foreign.id)],
    ]);

    const client = await tx.client.create({
      data: {
        brandId: brand.id,
        firstName: 'Maria',
        lastName: 'Test',
        phone: '+375290000011',
      },
    });
    const foreignClient = await tx.client.create({
      data: {
        brandId: foreignBrand.id,
        firstName: 'Other',
        lastName: 'Brand',
        phone: '+375290000012',
      },
    });

    const booking = (
      locationId: string,
      status: BookingStatus,
      startAt: Date,
      price: number,
      staff: { id: string; name: string },
      clientId = client.id,
    ) =>
      tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId,
          clientId,
          startAt,
          endAt: new Date(startAt.getTime() + 3_600_000),
          status,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
          items: {
            create: [
              {
                locationId,
                serviceId: services.get(locationId)!,
                staffId: staff.id,
                staffKind: 'PERSON',
                startAt,
                endAt: new Date(startAt.getTime() + 3_600_000),
                stage: 0,
                serviceTitle: 'Haircut',
                serviceDuration: 60,
                basePrice: price,
                staffPrice: price,
                listPrice: price,
                discountTotal: 0,
                chargedPrice: price,
                staffName: staff.name,
              },
            ],
          },
        },
      });
    const order = (
      locationId: string,
      currency: string,
      occurredAt: Date,
      extra: {
        bookingId?: string;
        status?: OrderStatus;
        clientId?: string;
      } = {},
    ) =>
      tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId,
          currency,
          occurredAt,
          clientId: extra.clientId ?? client.id,
          bookingId: extra.bookingId ?? null,
          status: extra.status ?? OrderStatus.ACTIVE,
          createdByName: 'e2e',
        },
      });
    let lineNo = 0;
    const line = async (
      orderId: string,
      title: string,
      lineTotal: number,
      extra: {
        quantity?: number;
        status?: OrderItemStatus;
        seller?: string;
      } = {},
    ) => {
      lineNo += 1;
      const { locationId } = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
      });
      return tx.orderItem.create({
        data: {
          orderId,
          locationId,
          type: OrderItemType.PRODUCT,
          status: extra.status ?? OrderItemStatus.CONFIRMED,
          title,
          unit: ProductUnit.PIECE,
          quantity: extra.quantity ?? 1,
          baseUnitPrice: lineTotal,
          listUnitPrice: lineTotal,
          unitPrice: lineTotal,
          lineSubtotal: lineTotal,
          lineTotal,
          sellerName: extra.seller ?? null,
          confirmedAt: new Date(now.getTime() + lineNo),
          createdAt: new Date(now.getTime() + lineNo),
        },
      });
    };
    const productReturn = async (
      orderId: string,
      locationId: string,
      itemId: string,
      lineTotal: number,
      status: OrderReturnStatus,
      quantity = 1,
    ) => {
      lineNo += 1;
      const posted = await tx.orderReturn.create({
        data: {
          locationId,
          orderId,
          status,
          reason: 'e2e',
          occurredAt: now,
          idempotencyKey: `return-${lineNo}`,
          requestHash: 'a'.repeat(64),
          createdByName: 'e2e',
        },
      });
      await tx.orderReturnItem.create({
        data: {
          returnId: posted.id,
          orderItemId: itemId,
          title: 'returned',
          quantity,
          listUnitPrice: lineTotal,
          unitPrice: lineTotal,
          lineSubtotal: lineTotal,
          lineTotal,
        },
      });
    };
    const pay = async (
      orderId: string,
      locationId: string,
      currency: string,
      type: PaymentType,
      method: PaymentMethod,
      amount: number,
      occurredAt: Date,
      voidedAt: Date | null = null,
    ) => {
      lineNo += 1;
      const operation = await tx.paymentOperation.create({
        data: {
          locationId,
          orderId,
          type,
          idempotencyKey: `pay-${lineNo}`,
          requestHash: 'b'.repeat(64),
          createdByName: 'e2e',
        },
      });
      await tx.payment.create({
        data: {
          operationId: operation.id,
          locationId,
          orderId,
          type,
          method,
          amount,
          currency,
          occurredAt,
          voidedAt,
          createdByName: 'e2e',
        },
      });
    };

    // V1: visit 100 + product 20 -> 120, paid in cash.
    const v1 = await booking(
      here.id,
      BookingStatus.COMPLETED,
      daysAgo(10),
      100,
      anna,
    );
    const o1 = await order(here.id, 'BYN', daysAgo(10), { bookingId: v1.id });
    await line(o1.id, 'Shampoo', 20);
    await pay(
      o1.id,
      here.id,
      'BYN',
      PaymentType.PAYMENT,
      PaymentMethod.CASH,
      120,
      daysAgo(10),
    );

    // S1: sale 35 with a posted return 10 (and a voided one 5), paid by card, then refunded 10.
    const s1 = await order(here.id, 'BYN', daysAgo(5));
    const mask = await line(s1.id, 'Mask', 35, { quantity: 2, seller: 'Anna' });
    await productReturn(s1.id, here.id, mask.id, 10, OrderReturnStatus.POSTED);
    await productReturn(s1.id, here.id, mask.id, 5, OrderReturnStatus.VOIDED);
    await pay(
      s1.id,
      here.id,
      'BYN',
      PaymentType.PAYMENT,
      PaymentMethod.CARD,
      35,
      daysAgo(5),
    );
    await pay(
      s1.id,
      here.id,
      'BYN',
      PaymentType.REFUND,
      PaymentMethod.CARD,
      10,
      daysAgo(4.5),
    );
    await pay(
      s1.id,
      here.id,
      'BYN',
      PaymentType.PAYMENT,
      PaymentMethod.CASH,
      999,
      daysAgo(4.4),
      daysAgo(4.3),
    );

    // V2: cancelled visit whose order kept a confirmed product: a sale, not a visit product.
    const v2 = await booking(
      here.id,
      BookingStatus.CANCELLED,
      daysAgo(3),
      40,
      boris,
    );
    const o2 = await order(here.id, 'BYN', daysAgo(3), { bookingId: v2.id });
    await line(o2.id, 'Oil', 15);

    // S2: voided sale, its lines are reversed.
    const s2 = await order(here.id, 'BYN', daysAgo(4), {
      status: OrderStatus.VOIDED,
    });
    await line(s2.id, 'Gel', 50, { status: OrderItemStatus.REVERSED });

    // Another currency.
    const v3 = await booking(
      other.id,
      BookingStatus.COMPLETED,
      daysAgo(2),
      30,
      xenia,
    );
    const s3 = await order(other.id, 'USD', daysAgo(1));
    await line(s3.id, 'Soap', 10);

    // Day boundary of Minsk (UTC+3): 00:30 of Nov 20 and 23:30 of Nov 19.
    const v4 = await booking(
      here.id,
      BookingStatus.COMPLETED,
      new Date('2026-11-19T21:30:00.000Z'),
      10,
      anna,
    );
    const v4b = await booking(
      here.id,
      BookingStatus.COMPLETED,
      new Date('2026-11-19T20:30:00.000Z'),
      11,
      boris,
    );

    // Never shown: a deleted location and a location of another brand.
    await booking(closed.id, BookingStatus.COMPLETED, daysAgo(1), 70, yan);
    const sClosed = await order(closed.id, 'BYN', daysAgo(1));
    await line(sClosed.id, 'Closed', 7);
    await pay(
      sClosed.id,
      closed.id,
      'BYN',
      PaymentType.PAYMENT,
      PaymentMethod.CASH,
      7,
      daysAgo(1),
    );
    await booking(foreign.id, BookingStatus.COMPLETED, daysAgo(1), 80, zoe);
    const sForeign = await order(foreign.id, 'BYN', daysAgo(1));
    await line(sForeign.id, 'Foreign', 8);
    await pay(
      sForeign.id,
      foreign.id,
      'BYN',
      PaymentType.PAYMENT,
      PaymentMethod.CASH,
      8,
      daysAgo(1),
    );

    return {
      brand,
      foreignBrand,
      here,
      other,
      foreign,
      user,
      client,
      foreignClient,
      v1,
      v2,
      v3,
      v4,
      v4b,
      s1,
      s2,
      s3,
      o2,
    };
  }

  function history(tx: Prisma.TransactionClient) {
    const locations = {
      listByBrand: (brandId: string) =>
        tx.location.findMany({
          where: { brandId, deletedAt: null },
          orderBy: { createdAt: 'asc' },
        }),
      getPaymentTracking: async (id: string) => {
        const location = await tx.location.findUniqueOrThrow({ where: { id } });
        return {
          mode: location.paymentTrackingMode,
          since: location.paymentTrackingSince,
        };
      },
    };
    const journal = new PaymentReadService(testDb(tx), {
      certificateCodes: async () => new Map(),
    } as never);
    const payments = {
      totalsByOrders: (ids: string[]) =>
        inTransaction(tx, () => journal.totalsByOrders(ids)),
    };
    const persistence = new OrderPersistenceService(testDb(tx), {} as never);
    const bookingPayments = new BookingPaymentReadService(
      locations as never,
      {
        productTotalsByBookings: (ids: string[]) =>
          inTransaction(tx, () => persistence.productTotalsByBookings(ids)),
      } as never,
      payments as never,
    );
    const orderPayments = new OrderPaymentsFacade(
      {} as never,
      {} as never,
      new OrderPaymentTrackingService(
        locations as never,
        new BookingVisitsService(testDb(tx)),
      ),
      payments as never,
      {
        soldCertificates: async () => new Map(),
        soldAbonements: async () => new Map(),
      } as never,
      {} as never,
    );
    const bookingHistory = new ClientBookingHistoryService(
      testDb(tx),
      bookingPayments,
    );
    const staff = {
      accessProfilesForUser: vi.fn((userId: string) =>
        tx.staff.findMany({ where: { userId, status: 'ACTIVE' } }),
      ),
    };
    const staffIdsByBookings = vi.spyOn(bookingHistory, 'staffIdsByBookings');
    return {
      staff,
      staffIdsByBookings,
      service: new ClientHistoryService(
        new ClientsService(
          testDb(tx),
          { emit: () => true } as never,
          {} as never,
        ),
        locations as never,
        bookingHistory,
        new ClientOrderHistoryService(testDb(tx), orderPayments),
        new ClientPaymentHistoryService(testDb(tx)),
        new ClientHistoryAccessService(staff as never, bookingHistory),
      ),
    };
  }

  const request = <T extends ClientHistoryRequestDto>(
    dto: T,
    values: Partial<T>,
  ): T => Object.assign(dto, values);
  const bookingsOf = (values: Partial<ClientBookingHistoryRequestDto> = {}) =>
    request(new ClientBookingHistoryRequestDto(), values);
  const listOf = (values: Partial<ClientHistoryRequestDto> = {}) =>
    request(new ClientHistoryRequestDto(), values);
  const manager = (
    data: Awaited<ReturnType<typeof seed>>,
    sub = 'manager-1',
  ) => ({
    ...authorizeTestToken({
      sub,
      role: UserRole.USER,
      brandMemberships: [],
      locationMemberships: [
        {
          locationId: data.here.id,
          brandId: data.brand.id,
          role: BusinessRole.MANAGER,
        },
      ],
    }),
  });
  const staffToken = (data: Awaited<ReturnType<typeof seed>>) =>
    authorizeTestToken({
      sub: data.user.id,
      role: UserRole.USER,
      brandMemberships: [],
      locationMemberships: [
        {
          locationId: data.here.id,
          brandId: data.brand.id,
          role: BusinessRole.STAFF,
        },
      ],
    });
  const money = (
    totals: Array<{ currency: string; count: number; amount: Prisma.Decimal }>,
  ) =>
    totals.map((total) => [
      total.currency,
      total.count,
      total.amount.toFixed(2),
    ]);

  it('lists bookings with the amount of the visit, its products and its payment', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const page = await service.bookings(
        manager(data),
        data.brand.id,
        data.client.id,
        bookingsOf(),
      );
      // The deleted location and the other brand never show up.
      expect(page.items.map((item) => item.row.id)).toEqual([
        data.v4.id,
        data.v4b.id,
        data.v3.id,
        data.v2.id,
        data.v1.id,
      ]);
      expect(page.totalItems).toBe(5);
      const byId = new Map(page.items.map((item) => [item.row.id, item]));

      // visit 100 + product 20 -> row 120 with products 20, paid in cash.
      const v1 = byId.get(data.v1.id)!;
      expect(v1.row.amount.toFixed(2)).toBe('120.00');
      expect(v1.row.products.toFixed(2)).toBe('20.00');
      expect(v1.row.payment).toMatchObject({
        status: 'PAID',
        methods: ['CASH'],
      });
      expect(v1.row.payment?.paidAmount.toFixed(2)).toBe('120.00');
      expect(v1.locationName).toBe('here');
      expect(v1.timezone).toBe('Europe/Minsk');
      expect(v1.row.currency).toBe('BYN');
      expect(v1.row.services).toEqual(['Haircut']);
      expect(v1.row.staff).toEqual(['Anna']);

      // A cancelled visit: no payment, its confirmed product belongs to the sales.
      const v2 = byId.get(data.v2.id)!;
      expect(v2.row.amount.toFixed(2)).toBe('40.00');
      expect(v2.row.products.toFixed(2)).toBe('0.00');
      expect(v2.row.payment).toBeNull();

      // Tracked, nothing marked: no payment method yet, nothing is owed.
      const v3 = byId.get(data.v3.id)!;
      expect(v3.row.payment?.status).toBe('NOT_SPECIFIED');
      expect(v3.row.payment?.paidAmount.toFixed(2)).toBe('0.00');
      expect(v3.row.currency).toBe('USD');

      // Totals: completed only, a currency of its own each.
      expect(money(page.totals)).toEqual([
        ['BYN', 3, '141.00'],
        ['USD', 1, '30.00'],
      ]);
    });
  });

  it('filters bookings by status; the totals stay completed only', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const cancelled = await service.bookings(
        manager(data),
        data.brand.id,
        data.client.id,
        bookingsOf({ status: BookingStatusEnum.CANCELLED }),
      );
      expect(cancelled.items.map((item) => item.row.id)).toEqual([data.v2.id]);
      expect(cancelled.totalItems).toBe(1);
      expect(cancelled.totals).toEqual([]);
    });
  });

  it('shows a sale once, with returns taken off; a visit order is never a sale', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const page = await service.sales(
        manager(data),
        data.brand.id,
        data.client.id,
        listOf(),
      );
      // The order of the completed visit V1 is not here; the one of the cancelled V2 is, once.
      expect(page.items.map((item) => item.row.id)).toEqual([
        data.s3.id,
        data.o2.id,
        data.s2.id,
        data.s1.id,
      ]);
      expect(page.totalItems).toBe(4);
      const byId = new Map(page.items.map((item) => [item.row.id, item]));

      // sale 35 with a return of 10 -> 25; the voided return is ignored.
      const s1 = byId.get(data.s1.id)!;
      expect(s1.row.amount.toFixed(2)).toBe('25.00');
      expect(s1.row.returned.toFixed(2)).toBe('10.00');
      expect(s1.row.items).toEqual([
        expect.objectContaining({ title: 'Mask', unit: 'PIECE' }),
      ]);
      expect(s1.row.items[0].quantity.toFixed(3)).toBe('2.000');
      expect(s1.row.items[0].returnedQuantity.toFixed(3)).toBe('1.000');
      expect(s1.row.sellers).toEqual(['Anna']);
      // Paid 35, refunded 10: exactly what is due.
      expect(s1.row.payment).toMatchObject({
        status: 'PAID',
        methods: ['CARD'],
      });

      // Voided: listed with 0.00, outside the totals.
      const s2 = byId.get(data.s2.id)!;
      expect(s2.row.status).toBe('VOIDED');
      expect(s2.row.amount.toFixed(2)).toBe('0.00');
      expect(s2.row.items.map((item) => item.title)).toEqual(['Gel']);

      expect(money(page.totals)).toEqual([
        ['BYN', 2, '40.00'],
        ['USD', 1, '10.00'],
      ]);
    });
  });

  it('lists sold product lines; a cancelled visit product has no booking', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const page = await service.products(
        manager(data),
        data.brand.id,
        data.client.id,
        listOf(),
      );
      expect(page.items.map((item) => item.row.title)).toEqual([
        'Soap',
        'Oil',
        'Mask',
        'Shampoo',
      ]);
      const byTitle = new Map(page.items.map((item) => [item.row.title, item]));
      expect(byTitle.get('Oil')!.row.bookingId).toBeNull();
      expect(byTitle.get('Shampoo')!.row.bookingId).toBe(data.v1.id);
      expect(byTitle.get('Shampoo')!.row.occurredAt).toEqual(daysAgo(10));
      const mask = byTitle.get('Mask')!.row;
      expect(mask.amount.toFixed(2)).toBe('25.00');
      expect(mask.returned.toFixed(2)).toBe('10.00');
      expect(mask.returnedQuantity.toFixed(3)).toBe('1.000');
      expect(mask.bookingId).toBeNull();
      expect(money(page.totals)).toEqual([
        ['BYN', 3, '60.00'],
        ['USD', 1, '10.00'],
      ]);
    });
  });

  it('hides voided payments and takes refunds off the totals', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const page = await service.payments(
        manager(data),
        data.brand.id,
        data.client.id,
        listOf(),
      );
      // The voided 999 and the records of the deleted and the other-brand location are absent.
      expect(
        page.items.map((item) => [
          item.row.type,
          item.row.method,
          item.row.amount.toFixed(2),
        ]),
      ).toEqual([
        [PaymentType.REFUND, PaymentMethod.CARD, '10.00'],
        [PaymentType.PAYMENT, PaymentMethod.CARD, '35.00'],
        [PaymentType.PAYMENT, PaymentMethod.CASH, '120.00'],
      ]);
      expect(page.totalItems).toBe(3);
      // 120 + 35 - 10
      expect(money(page.totals)).toEqual([['BYN', 3, '145.00']]);
      const visit = page.items[2].row;
      expect(visit.bookingId).toBe(data.v1.id);
      expect(visit.bookingStartAt).toEqual(daysAgo(10));
      expect(visit.titles).toEqual(['Shampoo']);
      expect(page.items[1].row.bookingId).toBeNull();
      expect(page.items[1].row.titles).toEqual(['Mask']);
    });
  });

  it('applies the day filter in the requested zone, across the boundary', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const ids = async (values: Partial<ClientBookingHistoryRequestDto>) =>
        (
          await service.bookings(
            manager(data),
            data.brand.id,
            data.client.id,
            bookingsOf(values),
          )
        ).items.map((item) => item.row.id);

      // 21:30 UTC is already Nov 20 in Minsk, 20:30 UTC is still Nov 19.
      expect(
        await ids({
          dateFrom: '2026-11-20',
          dateTo: '2026-11-20',
          timezone: 'Europe/Minsk',
        }),
      ).toEqual([data.v4.id]);
      expect(
        await ids({
          dateFrom: '2026-11-19',
          dateTo: '2026-11-19',
          timezone: 'Europe/Minsk',
        }),
      ).toEqual([data.v4b.id]);
      // The same instants are both on Nov 19 in UTC.
      expect(
        await ids({
          dateFrom: '2026-11-19',
          dateTo: '2026-11-19',
          timezone: 'UTC',
        }),
      ).toEqual([data.v4.id, data.v4b.id]);
      // Without a zone the first location of the brand decides: Minsk.
      expect(
        await ids({ dateFrom: '2026-11-20', dateTo: '2026-11-20' }),
      ).toEqual([data.v4.id]);
    });
  });

  it('sorts by amount and pages without overlap, totals unchanged', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const page = async (values: Partial<ClientBookingHistoryRequestDto>) =>
        service.bookings(
          manager(data),
          data.brand.id,
          data.client.id,
          bookingsOf({
            orderBy: ClientHistoryOrderBy.AMOUNT,
            pageSize: 2,
            ...values,
          }),
        );

      const first = await page({ page: 1 });
      const second = await page({ page: 2 });
      const third = await page({ page: 3 });
      // 120, 40, 30, 11, 10
      expect(first.items.map((item) => item.row.id)).toEqual([
        data.v1.id,
        data.v2.id,
      ]);
      expect(second.items.map((item) => item.row.id)).toEqual([
        data.v3.id,
        data.v4b.id,
      ]);
      expect(third.items.map((item) => item.row.id)).toEqual([data.v4.id]);
      for (const result of [first, second, third]) {
        expect(result.totalItems).toBe(5);
        expect(money(result.totals)).toEqual([
          ['BYN', 3, '141.00'],
          ['USD', 1, '30.00'],
        ]);
      }
      const ascending = await page({
        page: 1,
        orderDirection: OrderDirection.ASC,
      });
      expect(ascending.items.map((item) => item.row.id)).toEqual([
        data.v4.id,
        data.v4b.id,
      ]);

      // Sales by amount: 25, 15, 10, 0 (voided).
      const sales = await service.sales(
        manager(data),
        data.brand.id,
        data.client.id,
        listOf({ orderBy: ClientHistoryOrderBy.AMOUNT, pageSize: 3 }),
      );
      expect(sales.items.map((item) => item.row.amount.toFixed(2))).toEqual([
        '25.00',
        '15.00',
        '10.00',
      ]);
    });
  });

  it('never returns another brand: its client is unknown, its location matches nothing', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      await expect(
        service.bookings(
          manager(data),
          data.brand.id,
          data.foreignClient.id,
          bookingsOf(),
        ),
      ).rejects.toBeInstanceOf(NotFoundException);
      await expect(
        service.counts(data.brand.id, data.foreignClient.id),
      ).rejects.toBeInstanceOf(NotFoundException);

      // A location of another brand, with data of this client in it: nothing.
      const filter = { locationId: data.foreign.id };
      const token = manager(data);
      const brandId = data.brand.id;
      const clientId = data.client.id;
      for (const result of [
        await service.bookings(token, brandId, clientId, bookingsOf(filter)),
        await service.sales(token, brandId, clientId, listOf(filter)),
        await service.products(token, brandId, clientId, listOf(filter)),
        await service.payments(token, brandId, clientId, listOf(filter)),
      ]) {
        expect(result.items).toEqual([]);
        expect(result.totalItems).toBe(0);
        expect(result.totals).toEqual([]);
      }
      // The same location of this brand still works.
      const here = await service.bookings(
        token,
        brandId,
        clientId,
        bookingsOf({ locationId: data.here.id }),
      );
      expect(here.totalItems).toBe(4);
    });
  });

  it('counts the lists and names the locations that have rows', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const { service } = history(tx);
      const counts = await service.counts(data.brand.id, data.client.id);
      expect(counts).toMatchObject({
        bookings: 5,
        sales: 4,
        products: 4,
        payments: 3,
      });
      // The deleted location has rows too, but it is gone from the brand.
      expect(counts.locations).toEqual([
        { id: data.here.id, name: 'here' },
        { id: data.other.id, name: 'other' },
      ]);
    });
  });

  it('says whether the caller can open each row, reading profiles and staff in batches', async () => {
    await inRolledBackTransaction(async (tx) => {
      const data = await seed(tx);
      const everything = history(tx);
      const clientId = data.client.id;
      const brandId = data.brand.id;

      // A manager of `here` opens everything there, nothing in `other`.
      const asManager = await everything.service.bookings(
        manager(data),
        brandId,
        clientId,
        bookingsOf(),
      );
      expect(
        asManager.items.map((item) => [item.locationName, item.canOpen]),
      ).toEqual([
        ['here', true],
        ['here', true],
        ['other', false],
        ['here', true],
        ['here', true],
      ]);
      expect(everything.staff.accessProfilesForUser).not.toHaveBeenCalled();

      // Anna sees bookings she works on, and no sales (no order:read).
      const limited = history(tx);
      const token = staffToken(data);
      const bookings = await limited.service.bookings(
        token,
        brandId,
        clientId,
        bookingsOf(),
      );
      expect(bookings.items.map((item) => [item.row.id, item.canOpen])).toEqual(
        [
          [data.v4.id, true],
          [data.v4b.id, false],
          [data.v3.id, false],
          [data.v2.id, false],
          [data.v1.id, true],
        ],
      );
      expect(limited.staff.accessProfilesForUser).toHaveBeenCalledTimes(1);

      const sales = await limited.service.sales(
        token,
        brandId,
        clientId,
        listOf(),
      );
      expect(sales.items.every((item) => !item.canOpen)).toBe(true);

      // Products and payments of a visit follow the booking, those of a sale the order.
      const products = await limited.service.products(
        token,
        brandId,
        clientId,
        listOf(),
      );
      expect(
        products.items.map((item) => [item.row.title, item.canOpen]),
      ).toEqual([
        ['Soap', false],
        ['Oil', false],
        ['Mask', false],
        ['Shampoo', true],
      ]);
      const payments = await limited.service.payments(
        token,
        brandId,
        clientId,
        listOf(),
      );
      expect(payments.items.map((item) => item.canOpen)).toEqual([
        false,
        false,
        true,
      ]);
      expect(limited.staffIdsByBookings).toHaveBeenCalledTimes(2);
    });
  });
});
