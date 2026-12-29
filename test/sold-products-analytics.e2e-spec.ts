import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  OrderItemStatus,
  OrderItemType,
  OrderReturnStatus,
  PaymentMethod,
  PaymentType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { BookingsAggregatesService } from '../src/modules/bookings/aggregates/services/bookings-aggregates.service.js';
import { ClientRevenueAggregatesService } from '../src/modules/bookings/aggregates/services/client-revenue-aggregates.service.js';
import { SeriesGranularity } from '../src/modules/dashboard/enums/series-granularity.enum.js';
import { LoyaltyAnalyticsService } from '../src/modules/loyalty/services/loyalty-analytics.service.js';
import { OrdersAggregatesService } from '../src/modules/orders/aggregates/services/orders-aggregates.service.js';
import { OrderPriceAnalyticsService } from '../src/modules/orders/services/order-price-analytics.service.js';
import { PaymentsAggregatesService } from '../src/modules/payments/aggregates/services/payments-aggregates.service.js';

/**
 * Dashboard and analytics numbers after a product return, a certificate void with a refund and
 * an abonement refund (owner decision 2026-12-06: returns are netted everywhere). One «sold»
 * rule (src/modules/orders/sql/sold-product-line.sql.ts): a confirmed product line of an active
 * order minus its posted returns (amount, quantity and cost), a line returned in full is no
 * sale, products of a deleted visit are not counted. Runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');

/** The period under test: March 2030, UTC. */
const FROM = new Date('2030-03-01T00:00:00.000Z');
const TO = new Date('2030-04-01T00:00:00.000Z');
const at = (moment: string) => new Date(`2030-${moment}:00.000Z`);

describe.skipIf(!url)(
  'sold products in the dashboard and analytics on PostgreSQL',
  () => {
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
        data: { name: 'sold-products e2e' },
      });
      const location = await tx.location.create({
        data: {
          brandId: brand.id,
          name: 'Центр',
          countryCode: 'BY',
          currency: 'BYN',
          timezone: 'Europe/Minsk',
        },
      });
      const client = await tx.client.create({
        data: {
          brandId: brand.id,
          firstName: 'Maria',
          lastName: 'Test',
          phone: '+375290000031',
        },
      });
      const staff = await tx.staff.create({
        data: { kind: 'PERSON', locationId: location.id, name: 'Anna' },
      });

      let keys = 0;
      const order = (data: { bookingId?: string; occurredAt: Date }) =>
        tx.order.create({
          data: {
            number: Math.floor(Math.random() * 1000000000) + 1,
            locationId: location.id,
            clientId: client.id,
            bookingId: data.bookingId ?? null,
            currency: 'BYN',
            occurredAt: data.occurredAt,
            createdByName: 'e2e',
          },
        });
      const productLine = (
        orderId: string,
        line: { quantity: number; total: number; cost: number; when: Date },
      ) =>
        tx.orderItem.create({
          data: {
            orderId,
            locationId: location.id,
            type: OrderItemType.PRODUCT,
            status: OrderItemStatus.CONFIRMED,
            title: 'Шампунь',
            quantity: line.quantity,
            baseUnitPrice: line.total / line.quantity,
            listUnitPrice: line.total / line.quantity,
            unitPrice: line.total / line.quantity,
            lineSubtotal: line.total,
            lineTotal: line.total,
            lineCostSnapshot: line.cost,
            sellerStaffId: staff.id,
            sellerName: 'Anna',
            confirmedAt: line.when,
            occurredAt: line.when,
          },
        });
      const productReturn = async (
        orderId: string,
        item: { id: string },
        line: { quantity: number; total: number; cost: number; when: Date },
        status: OrderReturnStatus = OrderReturnStatus.POSTED,
      ) => {
        keys += 1;
        await tx.orderReturn.create({
          data: {
            locationId: location.id,
            orderId,
            status,
            reason: 'Не подошёл',
            occurredAt: line.when,
            idempotencyKey: `return-${keys}`,
            requestHash: 'a'.repeat(64),
            createdByName: 'e2e',
            items: {
              create: {
                orderItemId: item.id,
                title: 'Шампунь',
                quantity: line.quantity,
                listUnitPrice: line.total / line.quantity,
                unitPrice: line.total / line.quantity,
                lineSubtotal: line.total,
                lineTotal: line.total,
                lineCostSnapshot: line.cost,
                sellerStaffId: staff.id,
                sellerName: 'Anna',
              },
            },
          },
        });
      };
      const payment = async (
        orderId: string,
        type: PaymentType,
        parts: { method: PaymentMethod; amount: number }[],
        when: Date,
      ) => {
        keys += 1;
        await tx.paymentOperation.create({
          data: {
            locationId: location.id,
            orderId,
            type,
            idempotencyKey: `pay-${keys}`,
            requestHash: 'b'.repeat(64),
            createdByName: 'e2e',
            payments: {
              create: parts.map((part) => ({
                locationId: location.id,
                orderId,
                type,
                method: part.method,
                amount: part.amount,
                currency: 'BYN',
                occurredAt: when,
                createdByName: 'e2e',
              })),
            },
          },
        });
      };
      let serial = 0;
      /** A sold certificate or abonement, voided with money back. */
      const voidedAccount = async (
        type: LoyaltyAccountType,
        price: number,
        soldAt: Date,
        refund: { amount: number; when: Date },
      ) => {
        serial += 1;
        const sale = await tx.order.create({
          data: {
            number: Math.floor(Math.random() * 1000000000) + 1,
            locationId: location.id,
            clientId: client.id,
            currency: 'BYN',
            occurredAt: soldAt,
            createdByName: 'e2e',
            items: {
              create: {
                locationId: location.id,
                type:
                  type === LoyaltyAccountType.CERTIFICATE
                    ? OrderItemType.CERTIFICATE
                    : OrderItemType.ABONEMENT,
                status: OrderItemStatus.CONFIRMED,
                title: 'Sale',
                quantity: 1,
                baseUnitPrice: price,
                listUnitPrice: price,
                unitPrice: price,
                lineSubtotal: price,
                lineTotal: price,
                occurredAt: soldAt,
              },
            },
          },
          include: { items: true },
        });
        const account = await tx.loyaltyAccount.create({
          data: {
            brandId: brand.id,
            type,
            status: LoyaltyAccountStatus.VOIDED,
            clientId: client.id,
            serialNumber: serial,
            ...(type === LoyaltyAccountType.CERTIFICATE
              ? {
                  code: `S${String(serial).padStart(6, '0')}`,
                  publicToken: `S${String(serial).padStart(15, '0')}`,
                  terms: 'Terms',
                  forServices: true,
                  forProducts: true,
                  allLocations: true,
                }
              : {}),
            name: 'Sale',
            initialAmount: price,
            balance: 0,
            currency: 'BYN',
            validUntil: new Date('2031-01-01T00:00:00.000Z'),
            timezone: 'Europe/Minsk',
            soldLocationId: location.id,
            orderId: sale.id,
            orderItemId: sale.items[0].id,
            issuedAt: soldAt,
          },
        });
        const isCertificate = type === LoyaltyAccountType.CERTIFICATE;
        await tx.loyaltyEntry.create({
          data: {
            accountId: account.id,
            kind: LoyaltyEntryKind.ISSUE,
            amount: isCertificate ? price : 3,
            value: isCertificate ? null : price,
            balanceAfter: isCertificate ? price : 3,
            locationId: location.id,
            occurredAt: soldAt,
            createdByName: 'e2e',
          },
        });
        await tx.loyaltyEntry.create({
          data: {
            accountId: account.id,
            kind: LoyaltyEntryKind.VOID,
            amount: isCertificate ? -price : -3,
            value: isCertificate ? null : -price,
            balanceAfter: 0,
            refundAmount: refund.amount,
            locationId: null,
            occurredAt: refund.when,
            createdByName: 'e2e',
          },
        });
        return sale;
      };

      // A sale of 2 for 60.00 (cost 20.00), paid in cash; 1 returned for 30.00 (cost 10.00).
      const kept = await order({ occurredAt: at('03-10T10:00') });
      const keptLine = await productLine(kept.id, {
        quantity: 2,
        total: 60,
        cost: 20,
        when: at('03-10T10:00'),
      });
      await productReturn(kept.id, keptLine, {
        quantity: 1,
        total: 30,
        cost: 10,
        when: at('03-12T10:00'),
      });
      // A voided return changes nothing.
      await productReturn(
        kept.id,
        keptLine,
        { quantity: 1, total: 30, cost: 10, when: at('03-13T10:00') },
        OrderReturnStatus.VOIDED,
      );
      await payment(
        kept.id,
        PaymentType.PAYMENT,
        [{ method: PaymentMethod.CASH, amount: 60 }],
        at('03-10T10:00'),
      );
      await payment(
        kept.id,
        PaymentType.REFUND,
        [{ method: PaymentMethod.CASH, amount: 30 }],
        at('03-12T10:00'),
      );

      // A sale returned in full: no revenue, no buyer, no order of the seller.
      const gone = await order({ occurredAt: at('03-11T10:00') });
      const goneLine = await productLine(gone.id, {
        quantity: 1,
        total: 40,
        cost: 15,
        when: at('03-11T10:00'),
      });
      await productReturn(gone.id, goneLine, {
        quantity: 1,
        total: 40,
        cost: 15,
        when: at('03-11T12:00'),
      });

      // Products of a deleted visit are not counted.
      const deleted = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: client.id,
          startAt: at('03-14T10:00'),
          endAt: at('03-14T11:00'),
          status: BookingStatus.COMPLETED,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Maria',
          clientLastName: 'Test',
          deletedAt: at('03-15T10:00'),
        },
      });
      const visit = await order({
        bookingId: deleted.id,
        occurredAt: at('03-14T10:00'),
      });
      await productLine(visit.id, {
        quantity: 1,
        total: 50,
        cost: 5,
        when: at('03-14T11:00'),
      });

      // A certificate for 100.00 paid by card, voided with 40.00 back.
      const certificateSale = await voidedAccount(
        LoyaltyAccountType.CERTIFICATE,
        100,
        at('03-05T10:00'),
        {
          amount: 40,
          when: at('03-15T10:00'),
        },
      );
      await payment(
        certificateSale.id,
        PaymentType.PAYMENT,
        [{ method: PaymentMethod.CARD, amount: 100 }],
        at('03-05T10:00'),
      );
      await payment(
        certificateSale.id,
        PaymentType.REFUND,
        [{ method: PaymentMethod.CARD, amount: 40 }],
        at('03-15T10:00'),
      );

      // An abonement for 90.00 paid 45 cash + 45 card, «Вернуть» with 50.00: 45 card + 5 cash.
      const abonementSale = await voidedAccount(
        LoyaltyAccountType.ABONEMENT,
        90,
        at('03-06T10:00'),
        {
          amount: 50,
          when: at('03-16T10:00'),
        },
      );
      await payment(
        abonementSale.id,
        PaymentType.PAYMENT,
        [
          { method: PaymentMethod.CASH, amount: 45 },
          { method: PaymentMethod.CARD, amount: 45 },
        ],
        at('03-06T10:00'),
      );
      await payment(
        abonementSale.id,
        PaymentType.REFUND,
        [
          { method: PaymentMethod.CARD, amount: 45 },
          { method: PaymentMethod.CASH, amount: 5 },
        ],
        at('03-16T10:00'),
      );

      const bookings = new BookingsAggregatesService(testDb(tx));
      const payments = new PaymentsAggregatesService(testDb(tx));
      return {
        location,
        staff,
        client,
        orders: new OrdersAggregatesService(
          testDb(tx),
          bookings,
          new ClientRevenueAggregatesService(testDb(tx)),
          new PaymentsAggregatesService(testDb(tx)),
        ),
        loyalty: new LoyaltyAnalyticsService(testDb(tx)),
        payments,
        priceAnalytics: new OrderPriceAnalyticsService(testDb(tx)),
      };
    }

    it('every product metric counts what stayed sold', async () => {
      await inRolledBackTransaction(async (tx) => {
        const w = await world(tx);
        const range = { locationIds: [w.location.id], from: FROM, to: TO };

        // Dashboard: «Выручка», «Средний чек», «Услуги и товары».
        const snapshot = await w.orders.productSalesSnapshot(range);
        expect(snapshot.revenue.toFixed(2)).toBe('30.00');
        expect(snapshot.standaloneOrderCount).toBe(1);
        expect(snapshot.extraLinkedBookingCount).toBe(0);

        // Dashboard: revenue series.
        const series = await w.orders.productSalesSeries({
          ...range,
          granularity: SeriesGranularity.MONTH,
          timezone: 'UTC',
        });
        expect(series.map((row) => row.revenue.toFixed(2))).toEqual(['30.00']);

        // Dashboard: «Выручка по сотрудникам».
        const byStaff = await w.orders.productSalesByStaff(range);
        expect(byStaff).toHaveLength(1);
        expect(byStaff[0]).toMatchObject({
          staffId: w.staff.id,
          orderCount: 1,
        });
        expect(byStaff[0].revenue.toFixed(2)).toBe('30.00');

        // Product analytics: revenue, gross profit net of the returned cost, buyers.
        const kpi = await w.orders.productSalesKpiSnapshot(range);
        expect(kpi.revenue.toFixed(2)).toBe('30.00');
        expect(kpi.grossProfit.toFixed(2)).toBe('20.00');
        expect(kpi.buyerCount).toBe(1);
        expect(kpi.repeatBuyerCount).toBe(0);
        const kpiSeries = await w.orders.productSalesKpiSeries({
          ...range,
          granularity: SeriesGranularity.MONTH,
          timezone: 'UTC',
        });
        expect(kpiSeries.map((row) => row.grossProfit.toFixed(2))).toEqual([
          '20.00',
        ]);
        expect((await w.orders.productRevenue(range)).toFixed(2)).toBe('30.00');

        // Client analytics: product revenue per client.
        const clients = await w.orders.clientRevenue(range);
        expect(clients.revenue.toFixed(2)).toBe('30.00');
        expect(clients.activeClients).toBe(1);

        // Discounts report: the same lines (the deleted visit and the full return are out).
        const priced = await w.priceAnalytics.items(w.location.id, {
          from: FROM,
          to: TO,
          now: TO,
          changedOnly: false,
        });
        expect(priced.map((item) => item.quantity?.toFixed(3))).toEqual([
          '2.000',
        ]);
      });
    });

    it('certificate void and abonement refund come off the loyalty revenue', async () => {
      await inRolledBackTransaction(async (tx) => {
        const w = await world(tx);
        // Certificate 100 - 40 back, abonement 90 - 50 back.
        const loyalty = await w.loyalty.revenue({
          locationId: w.location.id,
          from: FROM,
          to: TO,
        });
        expect(loyalty.toFixed(2)).toBe('100.00');
        // The dashboard revenue (no visits here): products and the loyalty adjustment.
        const products = await w.orders.productSalesSnapshot({
          locationIds: [w.location.id],
          from: FROM,
          to: TO,
        });
        expect(products.revenue.plus(loyalty).toFixed(2)).toBe('130.00');
        // The rows of «Выручка по видам» keep what was not paid back, and add up to the adjustment.
        const byType = await w.loyalty.revenueByType({
          locationId: w.location.id,
          from: FROM,
          to: TO,
        });
        expect(byType.certificates.toFixed(2)).toBe('60.00');
        expect(byType.abonements.toFixed(2)).toBe('40.00');
        expect(byType.adjustment.toFixed(2)).toBe(loyalty.toFixed(2));
      });
    });

    it('the finance money block nets every refund by its method and day', async () => {
      await inRolledBackTransaction(async (tx) => {
        const w = await world(tx);
        const money = await w.payments.moneyTotals({
          locationId: w.location.id,
          from: FROM,
          to: TO,
        });
        // Cash: 60 - 30 (product) + 45 - 5 (abonement); card: 100 - 40 + 45 - 45.
        expect(money.cash.toFixed(2)).toBe('70.00');
        expect(money.card.toFixed(2)).toBe('60.00');
        expect(money.refundCash.toFixed(2)).toBe('35.00');
        expect(money.refundCard.toFixed(2)).toBe('85.00');
        expect(money.total.toFixed(2)).toBe('130.00');
      });
    });
  },
);
