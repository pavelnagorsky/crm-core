import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  LoyaltyPurchaseSource,
  LoyaltyRewardType,
  OrderItemStatus,
  OrderItemType,
  PaymentMethod,
  PaymentType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../src/modules/audit/enums/audit-event.enum.js';
import { AuditActor } from '../src/modules/audit/interfaces/audit-actor.interface.js';
import { ClientAcquisitionReadService } from '../src/modules/bookings/aggregates/services/client-acquisition-read.service.js';
import { ClientReportAggregatesService } from '../src/modules/bookings/aggregates/services/client-report-aggregates.service.js';
import { BookingReadService } from '../src/modules/bookings/services/read/booking-read.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { toMessage } from '../src/modules/domain-events/services/domain-event-relay.service.js';
import { LocationService } from '../src/modules/location/services/location.service.js';
import { BonusSpendScope } from '../src/modules/loyalty-bonuses/enums/bonus-spend-scope.enum.js';
import { LevelChangeReason } from '../src/modules/loyalty-bonuses/enums/level-change-reason.enum.js';
import {
  BonusProgramUpdated,
  LevelChanged,
} from '../src/modules/loyalty-bonuses/events/bonus.events.js';
import { BonusLevelData } from '../src/modules/loyalty-bonuses/interfaces/bonus-level-data.interface.js';
import { BonusProgramData } from '../src/modules/loyalty-bonuses/interfaces/bonus-program-data.interface.js';
import { BonusProgramFacade } from '../src/modules/loyalty-bonuses/program/bonus-program.facade.js';
import { BonusLevelRecountService } from '../src/modules/loyalty-bonuses/services/bonus-level-recount.service.js';
import { BonusNoticeLocationService } from '../src/modules/loyalty-bonuses/services/bonus-notice-location.service.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';
import { BonusPreviewStatsService } from '../src/modules/loyalty-bonuses/services/bonus-preview-stats.service.js';
import { BonusProgramService } from '../src/modules/loyalty-bonuses/services/bonus-program.service.js';
import { LoyaltyPurchasesService } from '../src/modules/loyalty-bonuses/services/loyalty-purchases.service.js';
import { PurchaseSourceReader } from '../src/modules/loyalty-bonuses/services/purchase-source.reader.js';
import { BonusEventsSubscriber } from '../src/modules/loyalty-bonuses/subscribers/bonus-events.subscriber.js';
import { LoyaltyFacade } from '../src/modules/loyalty/loyalty.facade.js';
import { BonusAccountsService } from '../src/modules/loyalty/services/bonus-accounts.service.js';
import { CertificateOrderReadsService } from '../src/modules/loyalty/services/certificate-order-reads.service.js';
import { OrdersFacade } from '../src/modules/orders/orders.facade.js';
import { orderPurchaseLines } from '../src/modules/orders/rules/order-purchase-lines.rules.js';
import { OrderPersistenceService } from '../src/modules/orders/services/order-persistence.service.js';
import { PaymentsFacade } from '../src/modules/payments/payments.facade.js';
import { PaymentReadService } from '../src/modules/payments/services/payment-read.service.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { AppException } from '../src/shared/exceptions/app.exception.js';

/**
 * The bonus program against a real PostgreSQL (docs/loyalty-stage2-api.md, sections 2, 2a, 3, 4):
 * a save with its event and audit, the level recount, level deletion, the purchase reader of the
 * backfill and the setup hints. Needs a migrated database in TEST_DATABASE_URL; each case seeds a
 * throwaway brand in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;

const ROLLBACK = new Error('rollback');

/** 15:00 in Minsk on 13 Dec 2026. */
const NOW = new Date('2026-12-13T12:00:00.000Z');

const ACTOR: AuditActor = { name: 'Анна', role: AuditActorRole.OWNER };

const d = (value: string) => new Prisma.Decimal(value);

describe.skipIf(!url)('loyalty bonus program on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  // The subscriber reads the clock itself: every case starts at NOW.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterAll(async () => {
    vi.useRealTimers();
    await db.$disconnect();
  });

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

  /** The services on the test transaction: their own transactions run inside it. */
  function services(tx: Prisma.TransactionClient) {
    const inTx = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (client: Prisma.TransactionClient) => unknown) => run(tx)
          : (target as unknown as Record<PropertyKey, unknown>)[key],
    }) as never;
    const accounts = new BonusAccountsService(testDb(inTx));
    const certificateReads = new CertificateOrderReadsService(testDb(inTx), {
      get: () => ({ domain: '' }),
    } as never);
    const loyalty = {
      clearBonusLevels: (ids: string[]) => accounts.clearLevels(ids),
      leveledBonusAccounts: (brandId: string) => accounts.leveled(brandId),
      bonusLevelsOf: (brandId: string, ids: string[]) =>
        accounts.levelsOf(brandId, ids),
      setBonusLevel: (input: never) => accounts.setLevel(input),
      refundedByOrderItems: (ids: string[]) =>
        certificateReads.refundedByOrderItems(ids),
    } as unknown as LoyaltyFacade;
    const locations = {
      listByBrand: (brandId: string) =>
        tx.location.findMany({
          where: { brandId, deletedAt: null },
          orderBy: { createdAt: 'asc' },
        }),
    } as unknown as LocationService;
    const audit = { record: vi.fn(async (_entry: unknown) => undefined) };
    const publisher = new DomainEventPublisher(audit as never, testDb(inTx));
    const programs = new BonusProgramFacade(testDb(inTx));
    const purchases = new LoyaltyPurchasesService(testDb(inTx));
    const program = new BonusProgramService(
      testDb(inTx),
      programs,
      loyalty,
      locations,
      purchases,
      publisher,
    );
    const clients = new ClientsService(
      testDb(inTx),
      publisher,
      new ClientAcquisitionReadService(testDb(inTx)),
    );
    const noticeLocations = new BonusNoticeLocationService(purchases, clients, {
      findIncludingDeleted: (id: string) =>
        new BookingReadService(testDb(inTx)).findIncludingDeleted(id),
    } as never);
    const recount = new BonusLevelRecountService(
      testDb(inTx),
      programs,
      program,
      loyalty,
      purchases,
      publisher,
      noticeLocations,
    );
    const bookingReads = new BookingReadService(testDb(inTx));
    const orderReads = new OrderPersistenceService(testDb(inTx), {} as never);
    const paymentReads = new PaymentReadService(testDb(inTx), {
      certificateCodes: async () => new Map(),
    } as never);
    const reader = new PurchaseSourceReader(
      {
        findIncludingDeleted: (id: string) =>
          bookingReads.findIncludingDeleted(id),
      } as unknown as BookingsFacade,
      {
        purchaseLines: async (ref: { bookingId: string }) => {
          const order = await orderReads.findAnyInTransaction(ref);
          return order ? orderPurchaseLines(order) : null;
        },
      } as unknown as OrdersFacade,
      {
        totalsByOrders: (ids: string[]) => paymentReads.totalsByOrders(ids),
      } as unknown as PaymentsFacade,
      loyalty,
    );
    return {
      program,
      purchases,
      reader,
      audit,
      subscriber: new BonusEventsSubscriber(recount, {} as never),
      preview: new BonusPreviewStatsService(
        program,
        purchases,
        new ClientReportAggregatesService(testDb(inTx)),
      ),
    };
  }

  async function seedBrand(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'bonus-program e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    let phone = 0;
    const client = (extra: Partial<Prisma.ClientUncheckedCreateInput> = {}) =>
      tx.client.create({
        data: {
          brandId: brand.id,
          firstName: 'Клиент',
          lastName: 'Тест',
          phone: `+37529000${String(++phone).padStart(4, '0')}`,
          ...extra,
        },
      });
    return { brand, location, client };
  }

  function purchase(
    tx: Prisma.TransactionClient,
    input: {
      brandId: string;
      clientId: string;
      locationId: string;
      occurredAt: Date;
      services?: string;
      prepaid?: string;
      products?: string;
      nonMoney?: string;
      active?: boolean;
      source?: LoyaltyPurchaseSource;
    },
  ) {
    const services = d(input.services ?? '0');
    const products = d(input.products ?? '0');
    const nonMoney = d(input.nonMoney ?? '0');
    const active = input.active ?? true;
    const source = input.source ?? LoyaltyPurchaseSource.BOOKING;
    return tx.loyaltyPurchase.create({
      data: {
        brandId: input.brandId,
        clientId: input.clientId,
        locationId: input.locationId,
        source,
        bookingId: source === LoyaltyPurchaseSource.BOOKING ? randomUUID() : null,
        orderId: source === LoyaltyPurchaseSource.ORDER ? randomUUID() : null,
        occurredAt: input.occurredAt,
        active,
        servicesAmount: services,
        prepaidAmount: d(input.prepaid ?? '0'),
        productsAmount: products,
        nonMoneyAmount: nonMoney,
        spendAmount: active
          ? Prisma.Decimal.max(0, services.plus(products).minus(nonMoney))
          : 0,
      },
    });
  }

  const level = (overrides: Partial<BonusLevelData>): BonusLevelData => ({
    id: null,
    name: 'Базовый',
    threshold: d('0'),
    rewardType: LoyaltyRewardType.BONUS,
    servicesPercent: d('5'),
    productsPercent: d('3'),
    ...overrides,
  });

  const programData = (overrides: Partial<BonusProgramData> = {}): BonusProgramData => ({
    enabled: true,
    countPurchasesFrom: '2025-12-13',
    maxPaymentPercent: 30,
    bonusSpendScope: BonusSpendScope.SERVICES,
    earnOnPrepaidSales: true,
    expiryDays: 180,
    welcomeBonus: 3,
    referralBonus: 15,
    referralMonthlyLimit: 5,
    levels: [level({}), level({ name: 'Серебро', threshold: d('500'), servicesPercent: d('7') })],
    ...overrides,
  });

  /** Events are read in the order of their time: a later step happens a second later. */
  const tick = () => vi.setSystemTime(Date.now() + 1000);

  /** Delivers the brand's undelivered events to the subscriber, as the relay would. */
  async function deliver(
    tx: Prisma.TransactionClient,
    brandId: string,
    subscriber: BonusEventsSubscriber,
  ) {
    tick();
    const rows = await tx.domainEvent.findMany({
      where: { brandId, type: BonusProgramUpdated.type, dispatchedAt: null },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });
    await tx.domainEvent.updateMany({
      where: { id: { in: rows.map((row) => row.id) } },
      data: { dispatchedAt: new Date() },
    });
    for (const row of rows)
      await subscriber.onProgramUpdated(toMessage(row) as never);
    tick();
  }

  const levelEvents = (tx: Prisma.TransactionClient, brandId: string) =>
    tx.domainEvent.findMany({
      where: { brandId, type: LevelChanged.type },
      orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
    });

  it('saves the program with its event and audit, raises clients by their sum once', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { brand, location, client } = await seedBrand(tx);
      const { program, subscriber, audit } = services(tx);
      const rich = await client();
      const poor = await client();
      const old = await client();
      const at = { brandId: brand.id, locationId: location.id };
      await purchase(tx, { ...at, clientId: rich.id, occurredAt: new Date('2026-06-01T10:00:00Z'), services: '400' });
      await purchase(tx, { ...at, clientId: rich.id, occurredAt: new Date('2026-11-01T10:00:00Z'), services: '150', products: '20', nonMoney: '30' });
      await purchase(tx, { ...at, clientId: poor.id, occurredAt: new Date('2026-11-01T10:00:00Z'), services: '100' });
      // Before the window: does not count.
      await purchase(tx, { ...at, clientId: old.id, occurredAt: new Date('2025-11-01T10:00:00Z'), services: '900' });

      expect((await program.get(brand.id, NOW)).program).toBeNull();
      const saved = await program.save(brand.id, programData(), ACTOR, NOW);
      expect(saved.program?.enabled).toBe(true);
      expect(saved.program?.enabledAt?.toISOString()).toBe(NOW.toISOString());
      expect(saved.currency).toBe('BYN');
      expect(saved.program?.levels.map((l) => [l.name, l.sortOrder])).toEqual([
        ['Базовый', 0],
        ['Серебро', 1],
      ]);
      const [updated] = await tx.domainEvent.findMany({
        where: { brandId: brand.id, type: BonusProgramUpdated.type },
      });
      expect(updated.data).toEqual({
        enabledChanged: true,
        levelsChanged: true,
        notifyLevelUp: false,
      });
      expect(audit.record.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          eventType: AuditEvent.BONUS_PROGRAM_UPDATED,
          actionType: 'CREATE',
          entityId: brand.id,
        }),
      );

      await deliver(tx, brand.id, subscriber);
      const silver = saved.program!.levels[1];
      const raised = await levelEvents(tx, brand.id);
      // The notice of a raise goes from the location of the client's last purchase.
      expect(raised.map((event) => event.locationId)).toEqual([location.id]);
      expect(raised.map((event) => event.data)).toEqual([
        expect.objectContaining({
          fromLevelId: null,
          toLevelId: silver.id,
          reason: LevelChangeReason.PROGRAM,
          notify: false,
        }),
      ]);
      const account = await tx.loyaltyAccount.findFirstOrThrow({
        where: { brandId: brand.id, clientId: rich.id, type: LoyaltyAccountType.BONUS },
      });
      expect(account.levelId).toBe(silver.id);
      expect(account.levelReachedOn?.toISOString().slice(0, 10)).toBe('2026-12-13');
      expect(account.levelReviewOn?.toISOString().slice(0, 10)).toBe('2027-12-13');
      expect(account.balance.toFixed(2)).toBe('0.00');

      const view = await program.get(brand.id, NOW);
      expect(view.clientsCount.get(silver.id)).toBe(1);
      expect(view.clientsCount.get(saved.program!.levels[0].id)).toBe(1);

      // The same event again changes nothing; an unchanged save publishes nothing.
      await tx.domainEvent.updateMany({
        where: { id: updated.id },
        data: { dispatchedAt: null },
      });
      await deliver(tx, brand.id, subscriber);
      expect(await levelEvents(tx, brand.id)).toHaveLength(1);
      await program.save(
        brand.id,
        programData({
          levels: saved.program!.levels.map((l) => ({ ...l, id: l.id })),
        }),
        ACTOR,
        NOW,
      );
      expect(
        await tx.domainEvent.count({
          where: { brandId: brand.id, type: BonusProgramUpdated.type },
        }),
      ).toBe(1);
    });
  });

  it('notifies on a lower threshold, drops accounts of a deleted level, checks the request', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { brand, location, client } = await seedBrand(tx);
      const { program, subscriber } = services(tx);
      const first = await client();
      const second = await client();
      const at = { brandId: brand.id, locationId: location.id };
      await purchase(tx, { ...at, clientId: first.id, occurredAt: new Date('2026-10-01T10:00:00Z'), services: '600' });
      await purchase(tx, { ...at, clientId: second.id, occurredAt: new Date('2026-10-01T10:00:00Z'), services: '350' });
      const saved = (await program.save(brand.id, programData(), ACTOR, NOW)).program!;
      await deliver(tx, brand.id, subscriber);
      const [base, silver] = saved.levels;

      // 500 -> 300 on a program that stays on: the second client is raised with a notice.
      await program.save(
        brand.id,
        programData({
          levels: [{ ...base }, { ...silver, threshold: d('300') }],
        }),
        ACTOR,
        NOW,
      );
      const [, lowered] = await tx.domainEvent.findMany({
        where: { brandId: brand.id, type: BonusProgramUpdated.type },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
      expect(lowered.data).toEqual({
        enabledChanged: false,
        levelsChanged: true,
        notifyLevelUp: true,
      });
      await deliver(tx, brand.id, subscriber);
      const raised = (await levelEvents(tx, brand.id)).map((event) => event.data);
      expect(raised).toHaveLength(2);
      expect(raised[1]).toEqual(
        expect.objectContaining({ toLevelId: silver.id, notify: true }),
      );

      // The level is deleted: both accounts drop to the first level in the save.
      await program.save(brand.id, programData({ levels: [{ ...base }] }), ACTOR, NOW);
      const dropped = (await levelEvents(tx, brand.id)).slice(2).map((event) => event.data);
      expect(dropped).toEqual([
        expect.objectContaining({ fromLevelId: silver.id, toLevelId: null, notify: false }),
        expect.objectContaining({ fromLevelId: silver.id, toLevelId: null, notify: false }),
      ]);
      expect(
        await tx.loyaltyAccount.count({
          where: { brandId: brand.id, levelId: { not: null } },
        }),
      ).toBe(0);

      const refused = async (data: BonusProgramData) => {
        try {
          await program.save(brand.id, data, ACTOR, NOW);
        } catch (error) {
          return error instanceof AppException
            ? { code: error.errorCode, payload: error.payload }
            : error;
        }
        return null;
      };
      expect(
        await refused(programData({ levels: [{ ...base }, level({ id: randomUUID(), name: 'X', threshold: d('10') })] })),
      ).toEqual({ code: 'LOYALTY_LEVELS_INVALID', payload: { reason: 'UNKNOWN_ID' } });
      expect(
        await refused(programData({ levels: [{ ...base }], countPurchasesFrom: '2025-12-12' })),
      ).toEqual(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
      expect(
        await refused(programData({ levels: [{ ...base }], countPurchasesFrom: '2026-12-14' })),
      ).toEqual(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
      // The saved day is accepted after it left the range.
      const later = new Date('2027-03-01T12:00:00.000Z');
      expect(
        await refused(programData({ levels: [{ ...base }], welcomeBonus: 5 })),
      ).toBeNull();
      await program.save(brand.id, programData({ levels: [{ ...base }], welcomeBonus: 6 }), ACTOR, later);

      await tx.location.create({
        data: { brandId: brand.id, name: 'Москва', countryCode: 'RU', currency: 'RUB', timezone: 'Europe/Moscow' },
      });
      expect(await refused(programData({ levels: [{ ...base }] }))).toEqual(
        expect.objectContaining({ code: 'LOYALTY_CURRENCY_MIXED' }),
      );
    });
  });

  it('reads a visit and a sale for the backfill: lines, returns, certificates, refunds', async () => {
    await inRolledBackTransaction(async (tx) => {
      const { brand, location, client } = await seedBrand(tx);
      const { reader, purchases } = services(tx);
      const buyer = await client();
      const startAt = new Date('2026-11-10T10:00:00Z');
      const booking = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: buyer.id,
          startAt,
          endAt: new Date(startAt.getTime() + 3_600_000),
          status: BookingStatus.COMPLETED,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Клиент',
          clientLastName: 'Тест',
        },
      });
      const line = (
        type: OrderItemType,
        total: number,
        status: OrderItemStatus = OrderItemStatus.CONFIRMED,
      ) => ({
        locationId: location.id,
        type,
        status,
        title: type,
        quantity: 1,
        baseUnitPrice: total,
        listUnitPrice: total,
        unitPrice: total,
        lineSubtotal: total,
        lineTotal: total,
      });
      const visitOrder = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          bookingId: booking.id,
          clientId: buyer.id,
          currency: 'BYN',
          occurredAt: startAt,
          createdByName: 'Анна',
          items: {
            create: [
              line(OrderItemType.SERVICE, 47.5),
              line(OrderItemType.PRODUCT, 30),
              line(OrderItemType.PRODUCT, 99, OrderItemStatus.DRAFT),
            ],
          },
        },
      });
      const sale = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: buyer.id,
          currency: 'BYN',
          occurredAt: new Date('2026-11-20T10:00:00Z'),
          createdByName: 'Анна',
          items: { create: [line(OrderItemType.CERTIFICATE, 50)] },
        },
        include: { items: true },
      });
      const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
      const certificate = await tx.loyaltyAccount.create({
        data: {
          brandId: brand.id,
          type: LoyaltyAccountType.CERTIFICATE,
          clientId: buyer.id,
          code: `B${suffix}Z`.slice(0, 7),
          serialNumber: 1,
          publicToken: `bonus${suffix}`,
          name: 'Подарок',
          initialAmount: 50,
          balance: 10,
          currency: 'BYN',
          validUntil: new Date('2027-11-20T00:00:00.000Z'),
          timezone: 'Europe/Minsk',
          forServices: true,
          forProducts: true,
          allLocations: true,
          terms: 'terms',
          soldLocationId: location.id,
          orderId: sale.id,
          orderItemId: sale.items[0].id,
          issuedAt: sale.occurredAt,
        },
      });
      const operation = await tx.paymentOperation.create({
        data: {
          locationId: location.id,
          orderId: visitOrder.id,
          type: PaymentType.PAYMENT,
          idempotencyKey: randomUUID(),
          requestHash: '0'.repeat(64),
          createdByName: 'Анна',
        },
      });
      const pay = (method: PaymentMethod, amount: number, accountId: string | null = null) =>
        tx.payment.create({
          data: {
            operationId: operation.id,
            locationId: location.id,
            orderId: visitOrder.id,
            type: PaymentType.PAYMENT,
            method,
            amount,
            currency: 'BYN',
            occurredAt: startAt,
            createdByName: 'Анна',
            accountId,
          },
        });
      await pay(PaymentMethod.CERTIFICATE, 40, certificate.id);
      await pay(PaymentMethod.CASH, 37.5);
      // 15.00 of the certificate given back in money.
      await tx.loyaltyEntry.create({
        data: {
          accountId: certificate.id,
          kind: LoyaltyEntryKind.VOID,
          amount: -10,
          balanceAfter: 0,
          refundAmount: 15,
          occurredAt: new Date('2026-11-25T10:00:00Z'),
          createdByName: 'Анна',
        },
      });

      const visit = await inTransaction(tx, () => reader.readVisit(booking.id));
      expect(visit).toEqual(
        expect.objectContaining({
          source: LoyaltyPurchaseSource.BOOKING,
          clientId: buyer.id,
          live: true,
          occurredAt: startAt,
        }),
      );
      expect(visit!.services.toFixed(2)).toBe('47.50');
      expect(visit!.products.toFixed(2)).toBe('30.00');
      expect(visit!.nonMoney.toFixed(2)).toBe('40.00');
      const sold = await inTransaction(tx, () => reader.readSale(sale.id));
      expect(sold!.prepaid.toFixed(2)).toBe('35.00');
      expect(sold!.live).toBe(true);
      expect(
        await inTransaction(tx, () => reader.readSale(visitOrder.id)),
      ).toBeNull();

      expect(
        await inTransaction(tx, () =>
          purchases.insertMissing(brand.id, [visit!, sold!]),
        ),
      ).toBe(2);
      expect(
        await inTransaction(tx, () =>
          purchases.insertMissing(brand.id, [visit!]),
        ),
      ).toBe(0);
      const rows = await tx.loyaltyPurchase.findMany({
        where: { brandId: brand.id },
        orderBy: { occurredAt: 'asc' },
      });
      expect(
        rows.map((row) => [
          row.source,
          row.servicesAmount.toFixed(2),
          row.prepaidAmount.toFixed(2),
          row.spendAmount.toFixed(2),
          row.servicesPercent,
        ]),
      ).toEqual([
        [LoyaltyPurchaseSource.BOOKING, '47.50', '0.00', '37.50', null],
        [LoyaltyPurchaseSource.ORDER, '35.00', '35.00', '35.00', null],
      ]);
    });
  });

  describe('setup hints', () => {
    it('is all null for an empty brand', async () => {
      await inRolledBackTransaction(async (tx) => {
        const { brand } = await seedBrand(tx);
        expect(await services(tx).preview.get(brand.id, NOW)).toEqual({
          currency: 'BYN',
          averageCheck: null,
          servicesShare: null,
          productsShare: null,
          lastMonth: null,
        });
      });
    });

    it('counts full months of the brand zone at active locations, money net of certificates and bonuses', async () => {
      await inRolledBackTransaction(async (tx) => {
        const { brand, location, client } = await seedBrand(tx);
        const { preview } = services(tx);
        const closed = await tx.location.create({
          data: {
            brandId: brand.id,
            name: 'Закрыт',
            countryCode: 'BY',
            currency: 'BYN',
            timezone: 'Europe/Minsk',
            deletedAt: new Date('2026-01-01T00:00:00Z'),
          },
        });
        const buyer = await client();
        const at = { brandId: brand.id, locationId: location.id, clientId: buyer.id };
        // 1 Nov 00:30 in Minsk: November.
        await purchase(tx, { ...at, occurredAt: new Date('2026-10-31T21:30:00Z'), services: '47.50', products: '30', nonMoney: '40' });
        // 1 Dec 00:30 in Minsk: the current month, out.
        await purchase(tx, { ...at, occurredAt: new Date('2026-11-30T21:30:00Z'), services: '1000' });
        // September: in the 3 months, not in the last one.
        await purchase(tx, { ...at, occurredAt: new Date('2026-09-15T10:00:00Z'), services: '62.50' });
        // August: before the 3 months.
        await purchase(tx, { ...at, occurredAt: new Date('2026-08-15T10:00:00Z'), services: '500' });
        // A closed location and an inactive visit: out.
        await purchase(tx, { ...at, locationId: closed.id, occurredAt: new Date('2026-11-15T10:00:00Z'), services: '700' });
        await purchase(tx, { ...at, occurredAt: new Date('2026-11-16T10:00:00Z'), services: '300', active: false });
        // A certificate sale in November.
        await purchase(tx, { ...at, source: LoyaltyPurchaseSource.ORDER, occurredAt: new Date('2026-11-20T10:00:00Z'), services: '200', prepaid: '200' });

        const stats = await preview.get(brand.id, NOW);
        expect(stats.averageCheck?.toFixed(2)).toBe('50.00');
        expect(stats.servicesShare).toBe(0.8548);
        expect(stats.productsShare).toBe(0.1452);
        expect(stats.lastMonth?.month).toBe('2026-11');
        expect(stats.lastMonth?.visitsCount).toBe(1);
        expect(stats.lastMonth?.servicesAmount.toFixed(2)).toBe('22.98');
        expect(stats.lastMonth?.productsAmount.toFixed(2)).toBe('14.52');
        expect(stats.lastMonth?.prepaidAmount.toFixed(2)).toBe('200.00');
      });
    });

    it('counts new clients by their first completed visit, imported clients too, not visits without a client', async () => {
      await inRolledBackTransaction(async (tx) => {
        const { brand, location, client } = await seedBrand(tx);
        const { preview } = services(tx);
        const visit = (
          clientId: string | null,
          startAt: Date,
          status: BookingStatus = BookingStatus.COMPLETED,
        ) =>
          tx.booking.create({
            data: {
              number: Math.floor(Math.random() * 1000000000) + 1,
              locationId: location.id,
              clientId,
              startAt,
              endAt: new Date(startAt.getTime() + 3_600_000),
              status,
              channel: BookingChannel.MANUAL,
              clientFirstName: 'Клиент',
              clientLastName: 'Тест',
            },
          });
        const fresh = await client();
        const imported = await client({ importedAt: new Date('2026-01-01T00:00:00Z') });
        const returning = await client();
        const cancelledBefore = await client();
        await visit(fresh.id, new Date('2026-11-05T10:00:00Z'));
        await visit(fresh.id, new Date('2026-11-25T10:00:00Z'));
        await visit(imported.id, new Date('2026-11-06T10:00:00Z'));
        await visit(returning.id, new Date('2026-09-01T10:00:00Z'));
        await visit(returning.id, new Date('2026-11-07T10:00:00Z'));
        await visit(cancelledBefore.id, new Date('2026-10-01T10:00:00Z'), BookingStatus.CANCELLED);
        await visit(cancelledBefore.id, new Date('2026-11-08T10:00:00Z'));
        await visit(null, new Date('2026-11-09T10:00:00Z'));
        // 1 Dec 00:30 in Minsk: the current month.
        await visit((await client()).id, new Date('2026-11-30T21:30:00Z'));
        // No purchases at all: the month has no visits or sales to show.
        expect((await preview.get(brand.id, NOW)).lastMonth).toBeNull();

        await purchase(tx, {
          brandId: brand.id,
          locationId: location.id,
          clientId: fresh.id,
          occurredAt: new Date('2026-11-05T10:00:00Z'),
          services: '40',
        });
        expect((await preview.get(brand.id, NOW)).lastMonth?.newClientsCount).toBe(3);
      });
    });
  });
});
