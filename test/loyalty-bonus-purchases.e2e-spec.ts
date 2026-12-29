import { ClientReferralPending } from '../src/modules/clients/events/client.events.js';
import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BookingChannel,
  BookingStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  LoyaltyRewardType,
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  PaymentMethod,
  PaymentType,
  Prisma,
  PrismaClient,
  ReferralRewardState,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../src/modules/audit/interfaces/audit-actor.interface.js';
import { ClientAcquisitionReadService } from '../src/modules/bookings/aggregates/services/client-acquisition-read.service.js';
import { BookingReadService } from '../src/modules/bookings/services/read/booking-read.service.js';
import { BookingsFacade } from '../src/modules/bookings/bookings.facade.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../src/modules/location/services/location.service.js';
import { BonusSpendScope } from '../src/modules/loyalty-bonuses/enums/bonus-spend-scope.enum.js';
import { LevelChangeReason } from '../src/modules/loyalty-bonuses/enums/level-change-reason.enum.js';
import {
  BonusesEarned,
  LevelChanged,
  ReferralRewarded,
} from '../src/modules/loyalty-bonuses/events/bonus.events.js';
import { BonusLevelData } from '../src/modules/loyalty-bonuses/interfaces/bonus-level-data.interface.js';
import { BonusProgramData } from '../src/modules/loyalty-bonuses/interfaces/bonus-program-data.interface.js';
import { PurchaseRef } from '../src/modules/loyalty-bonuses/interfaces/purchase-ref.interface.js';
import { BonusProgramFacade } from '../src/modules/loyalty-bonuses/program/bonus-program.facade.js';
import { BonusLevelChangeService } from '../src/modules/loyalty-bonuses/services/bonus-level-change.service.js';
import { BonusProgramService } from '../src/modules/loyalty-bonuses/services/bonus-program.service.js';
import { BonusRewardsService } from '../src/modules/loyalty-bonuses/services/bonus-rewards.service.js';
import { LoyaltyPurchasesService } from '../src/modules/loyalty-bonuses/services/loyalty-purchases.service.js';
import { PurchaseSourceReader } from '../src/modules/loyalty-bonuses/services/purchase-source.reader.js';
import { PurchaseSyncService } from '../src/modules/loyalty-bonuses/services/purchase-sync.service.js';
import { BonusLedgerFacade } from '../src/modules/loyalty/bonus-ledger.facade.js';
import { LoyaltyFacade } from '../src/modules/loyalty/loyalty.facade.js';
import { BonusAccountsService } from '../src/modules/loyalty/services/bonus-accounts.service.js';
import { BonusLedgerService } from '../src/modules/loyalty/services/bonus-ledger.service.js';
import { CertificateOrderReadsService } from '../src/modules/loyalty/services/certificate-order-reads.service.js';
import { LoyaltyAccountsService } from '../src/modules/loyalty/services/loyalty-accounts.service.js';
import { LoyaltyJournalService } from '../src/modules/loyalty/services/loyalty-journal.service.js';
import { OrdersFacade } from '../src/modules/orders/orders.facade.js';
import { orderPurchaseLines } from '../src/modules/orders/rules/order-purchase-lines.rules.js';
import { OrderPersistenceService } from '../src/modules/orders/services/order-persistence.service.js';
import { PaymentsFacade } from '../src/modules/payments/payments.facade.js';
import { PaymentReadService } from '../src/modules/payments/services/payment-read.service.js';

/**
 * Purchases and bonuses against a real PostgreSQL (docs/loyalty-stage2-api.md, sections 3, 4, 7):
 * accrual with certificates, forgiveness and its repayment, repeated and reordered events, the
 * rule snapshot, a moved visit, WELCOME and REFERRAL with the monthly limit, the level raise and
 * rollback, certificate and abonement sales with the switch on and off, an abonement visit with
 * an extra payment. Each case seeds a throwaway brand in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;

const ROLLBACK = new Error('rollback');

/** 15:00 in Minsk on 13 Dec 2026. */
const NOW = new Date('2026-12-13T12:00:00.000Z');

const ACTOR: AuditActor = { name: 'Анна', role: AuditActorRole.OWNER };

const d = (value: string | number) => new Prisma.Decimal(value);

describe.skipIf(!url)('loyalty bonus purchases on PostgreSQL', () => {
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

  /** The services on the test transaction: their own transactions run inside it. */
  function services(tx: Prisma.TransactionClient, ownTransactions = false) {
    const inTx = (
      ownTransactions
        ? tx
        : new Proxy(tx, {
            get: (target, key) =>
              key === '$transaction'
                ? (run: (client: Prisma.TransactionClient) => unknown) => run(tx)
                : (target as unknown as Record<PropertyKey, unknown>)[key],
          })
    ) as never;
    const accounts = new BonusAccountsService(testDb(inTx));
    const certificateReads = new CertificateOrderReadsService(testDb(inTx), {
      get: () => ({ domain: '' }),
    } as never);
    const soldAccounts = new LoyaltyAccountsService(testDb(inTx));
    const loyalty = {
      clearBonusLevels: (ids: string[]) => accounts.clearLevels(ids),
      leveledBonusAccounts: (brandId: string) => accounts.leveled(brandId),
      bonusLevelsOf: (brandId: string, ids: string[]) =>
        accounts.levelsOf(brandId, ids),
      setBonusLevel: (input: never) => accounts.setLevel(input),
      refundedByOrderItems: (ids: string[]) =>
        certificateReads.refundedByOrderItems(ids),
      findAccount: (id: string) => soldAccounts.findSoldById(id),
    } as unknown as LoyaltyFacade;
    const ledger = new BonusLedgerFacade(
      new BonusLedgerService(
        testDb(inTx),
        accounts,
        new LoyaltyJournalService(testDb(inTx)),
      ),
    );
    const locations = {
      listByBrand: (brandId: string) =>
        tx.location.findMany({ where: { brandId, deletedAt: null }, orderBy: { createdAt: 'asc' } }),
    } as unknown as LocationService;
    const audit = { record: vi.fn(async () => undefined) };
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
    const bookingReads = new BookingReadService(testDb(inTx));
    const orderReads = new OrderPersistenceService(testDb(inTx), {} as never);
    const paymentReads = new PaymentReadService(testDb(inTx), {
      certificateCodes: async () => new Map(),
    } as never);
    const orders = {
      purchaseLines: async (ref: { bookingId: string }) => {
        const order = await orderReads.findAnyInTransaction(ref);
        return order ? orderPurchaseLines(order) : null;
      },
    } as unknown as OrdersFacade;
    const reader = new PurchaseSourceReader(
      {
        findIncludingDeleted: (id: string) =>
          bookingReads.findIncludingDeleted(id),
      } as unknown as BookingsFacade,
      orders,
      {
        totalsByOrders: (ids: string[]) => paymentReads.totalsByOrders(ids),
      } as unknown as PaymentsFacade,
      loyalty,
    );
    const visits = new ClientAcquisitionReadService(testDb(inTx));
    const clients = new ClientsService(testDb(inTx), publisher, visits);
    const rewards = new BonusRewardsService(visits, clients, ledger, publisher);
    const levels = new BonusLevelChangeService(loyalty, purchases, publisher);
    const sync = new PurchaseSyncService(
      testDb(inTx),
      reader,
      orders,
      clients,
      programs,
      program,
      loyalty,
      ledger,
      purchases,
      rewards,
      levels,
      publisher,
    );
    return { program, syncService: sync, clients, ledger };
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
    welcomeBonus: 0,
    referralBonus: 0,
    referralMonthlyLimit: null,
    levels: [level({})],
    ...overrides,
  });

  async function seed(tx: Prisma.TransactionClient, program: BonusProgramData | null = programData()) {
    const brand = await tx.brand.create({ data: { name: 'bonus-purchases e2e' } });
    const location = await tx.location.create({
      data: {
        brandId: brand.id,
        name: 'Центр',
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const all = services(tx);
    if (program) await all.program.save(brand.id, program, ACTOR, NOW);
    let phone = 0;
    const client = (extra: Partial<Prisma.ClientUncheckedCreateInput> = {}) =>
      tx.client.create({
        data: {
          brandId: brand.id,
          firstName: 'Клиент',
          lastName: 'Тест',
          phone: `+37533000${String(++phone).padStart(4, '0')}`,
          ...extra,
        },
      });
    const line = (type: OrderItemType, total: number) => ({
      locationId: location.id,
      type,
      status: OrderItemStatus.CONFIRMED,
      title: type,
      quantity: 1,
      baseUnitPrice: total,
      listUnitPrice: total,
      unitPrice: total,
      lineSubtotal: total,
      lineTotal: total,
    });
    /** A visit with its order lines. */
    const visit = async (
      clientId: string | null,
      lines: Array<[OrderItemType, number]>,
      startAt = new Date('2026-12-10T10:00:00Z'),
      status: BookingStatus = BookingStatus.COMPLETED,
    ) => {
      const booking = await tx.booking.create({
        data: {
          number: Math.floor(Math.random() * 1_000_000_000) + 1,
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
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1_000_000_000) + 1,
          locationId: location.id,
          bookingId: booking.id,
          clientId,
          currency: 'BYN',
          occurredAt: startAt,
          createdByName: 'Анна',
          items: { create: lines.map(([type, total]) => line(type, total)) },
        },
      });
      return { booking, order };
    };
    /** A sale (an order without a visit) with its lines. */
    const sale = (clientId: string, lines: Array<[OrderItemType, number]>) =>
      tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1_000_000_000) + 1,
          locationId: location.id,
          clientId,
          currency: 'BYN',
          occurredAt: new Date('2026-12-11T10:00:00Z'),
          createdByName: 'Анна',
          items: { create: lines.map(([type, total]) => line(type, total)) },
        },
        include: { items: true },
      });
    const pay = async (orderId: string, method: PaymentMethod, amount: number, accountId: string | null = null) => {
      const operation = await tx.paymentOperation.create({
        data: {
          locationId: location.id,
          orderId,
          type: PaymentType.PAYMENT,
          idempotencyKey: randomUUID(),
          requestHash: '0'.repeat(64),
          createdByName: 'Анна',
        },
      });
      return tx.payment.create({
        data: {
          operationId: operation.id,
          locationId: location.id,
          orderId,
          type: PaymentType.PAYMENT,
          method,
          amount,
          currency: 'BYN',
          occurredAt: NOW,
          createdByName: 'Анна',
          accountId,
        },
      });
    };
    let serial = 0;
    /** A sold certificate or abonement account of a sale line. */
    const soldAccount = (
      type: LoyaltyAccountType,
      order: { id: string; occurredAt: Date; items: Array<{ id: string }> },
      ownerId: string,
      amount: number,
    ) => {
      const suffix = Math.random().toString(36).slice(2, 8).toUpperCase();
      return tx.loyaltyAccount.create({
        data: {
          brandId: brand.id,
          type,
          clientId: ownerId,
          code: type === LoyaltyAccountType.CERTIFICATE ? `P${suffix}`.slice(0, 7) : null,
          serialNumber: ++serial,
          publicToken: type === LoyaltyAccountType.CERTIFICATE ? `bp${suffix}${serial}` : null,
          name: 'Подарок',
          initialAmount: amount,
          balance: amount,
          currency: 'BYN',
          validUntil: new Date('2027-12-11T00:00:00.000Z'),
          timezone: 'Europe/Minsk',
          ...(type === LoyaltyAccountType.CERTIFICATE
            ? { forServices: true, forProducts: true, allLocations: true, terms: 'terms' }
            : {}),
          soldLocationId: location.id,
          orderId: order.id,
          orderItemId: order.items[0].id,
          issuedAt: order.occurredAt,
        },
      });
    };
    const sync = (ref: PurchaseRef) =>
      inTransaction(tx, () =>
        all.syncService.syncPurchase(ref, {
          brandId: brand.id,
          actor: ACTOR,
          now: NOW,
        }),
      );
    const account = (clientId: string) =>
      tx.loyaltyAccount.findFirst({
        where: { brandId: brand.id, clientId, type: LoyaltyAccountType.BONUS },
      });
    const balance = async (clientId: string) => (await account(clientId))?.balance.toNumber() ?? 0;
    /** The client spends bonuses: a REDEEM line, as a bonus payment writes it. */
    const spend = async (clientId: string, amount: number) => {
      const row = (await account(clientId))!;
      const after = row.balance.minus(amount);
      await tx.loyaltyEntry.create({
        data: {
          accountId: row.id,
          kind: LoyaltyEntryKind.REDEEM,
          amount: -amount,
          balanceAfter: after,
          occurredAt: NOW,
          createdByName: 'Анна',
        },
      });
      await tx.loyaltyAccount.update({ where: { id: row.id }, data: { balance: after } });
    };
    const purchaseOf = (ref: { bookingId: string } | { orderId: string }) =>
      tx.loyaltyPurchase.findUniqueOrThrow({ where: ref });
    const events = (type: { type: string }) =>
      tx.domainEvent.findMany({
        where: { brandId: brand.id, type: type.type },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
    const lines = async (clientId: string) => {
      const row = await account(clientId);
      if (!row) return [];
      const entries = await tx.loyaltyEntry.findMany({
        where: { accountId: row.id },
        orderBy: { createdAt: 'asc' },
      });
      return entries.map((entry) => [
        entry.kind,
        entry.amount.toNumber(),
        entry.requestedAmount?.toNumber() ?? null,
      ]);
    };
    return {
      brand,
      location,
      client,
      visit,
      sale,
      pay,
      soldAccount,
      sync,
      balance,
      spend,
      purchaseOf,
      events,
      lines,
      account,
      ...all,
    };
  }

  it('earns on a completed visit net of certificates, a repeat writes nothing, one bonuses-earned', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const maria = await s.client();
      const certificateOwner = await s.client();
      const { booking, order } = await s.visit(maria.id, [
        [OrderItemType.SERVICE, 47.5],
        [OrderItemType.PRODUCT, 30],
      ]);
      // Without a certificate: 47.50 × 5% + 30 × 3% = 3.275 -> 3.
      await s.sync({ bookingId: booking.id });
      expect(await s.lines(maria.id)).toEqual([[LoyaltyEntryKind.EARN, 3, null]]);
      const first = await s.purchaseOf({ bookingId: booking.id });
      expect(first.levelName).toBe('Базовый');
      expect(first.servicesPercent?.toFixed(2)).toBe('5.00');
      expect(first.earnsOnPrepaid).toBe(true);
      expect(first.earnedEventAt?.toISOString()).toBe(NOW.toISOString());

      // 40.00 by a certificate: the contract example, 2 bonuses; the order event goes to the visit.
      const sold = await s.sale(certificateOwner.id, [[OrderItemType.CERTIFICATE, 50]]);
      const certificate = await s.soldAccount(LoyaltyAccountType.CERTIFICATE, sold, certificateOwner.id, 50);
      await s.pay(order.id, PaymentMethod.CERTIFICATE, 40, certificate.id);
      await s.sync({ orderId: order.id });
      await s.sync({ orderId: order.id });
      await s.sync({ bookingId: booking.id });
      expect(await s.lines(maria.id)).toEqual([
        [LoyaltyEntryKind.EARN, 3, null],
        [LoyaltyEntryKind.EARN, -1, null],
      ]);
      const purchase = await s.purchaseOf({ bookingId: booking.id });
      expect(purchase.spendAmount.toFixed(2)).toBe('37.50');
      expect(purchase.bonusTarget).toBe(2);
      const earned = await s.events(BonusesEarned);
      expect(earned.map((event) => event.data)).toEqual([
        { accountId: (await s.account(maria.id))!.id, purchaseId: purchase.id, amount: 3, balance: 3 },
      ]);
      expect((await s.account(maria.id))!.lastActivityOn?.toISOString().slice(0, 10)).toBe('2026-12-10');
    });
  });

  it('forgives what was spent, repays the forgiven part first; reversed events converge', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const maria = await s.client();
      const { booking } = await s.visit(maria.id, [[OrderItemType.SERVICE, 200]]);
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(10);
      await s.spend(maria.id, 6);

      // Completed by mistake: 4 left, 6 forgiven.
      await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.CONFIRMED } });
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(0);
      let purchase = await s.purchaseOf({ bookingId: booking.id });
      expect([purchase.active, purchase.bonusTarget, purchase.bonusForgiven]).toEqual([false, 0, 6]);
      expect((await s.lines(maria.id)).at(-1)).toEqual([LoyaltyEntryKind.EARN, -4, -10]);
      // The same event again takes nothing more.
      await s.sync({ bookingId: booking.id });
      expect((await s.lines(maria.id)).length).toBe(3);

      // Completed again: the 6 the client kept are repaid first, 4 come back.
      await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.COMPLETED } });
      await s.sync({ bookingId: booking.id });
      purchase = await s.purchaseOf({ bookingId: booking.id });
      expect([purchase.active, purchase.bonusTarget, purchase.bonusForgiven]).toEqual([true, 10, 0]);
      expect(await s.balance(maria.id)).toBe(4);
      // One bonuses-earned for the purchase, not one per activation.
      expect(await s.events(BonusesEarned)).toHaveLength(1);

      // Cancelled, then events of both changes arrive in any order: the state of the visit wins.
      await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.CANCELLED } });
      await s.sync({ orderId: (await tx.order.findFirstOrThrow({ where: { bookingId: booking.id } })).id });
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(0);
      purchase = await s.purchaseOf({ bookingId: booking.id });
      expect([purchase.active, purchase.bonusForgiven]).toEqual([false, 6]);
    });
  });

  it('keeps the rule snapshot; a visit completed with the program off never earns', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const maria = await s.client();
      const { booking, order } = await s.visit(maria.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(5);
      const saved = (await s.program.get(s.brand.id, NOW)).program!;
      await s.program.save(
        s.brand.id,
        programData({ levels: [{ ...saved.levels[0], servicesPercent: d('10') }] }),
        ACTOR,
        NOW,
      );
      // A price change after the new percent: 5% of the snapshot still.
      await tx.orderItem.updateMany({ where: { orderId: order.id }, data: { lineTotal: 120 } });
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(6);

      await s.program.save(
        s.brand.id,
        programData({ enabled: false, levels: [{ ...saved.levels[0], servicesPercent: d('10') }] }),
        ACTOR,
        NOW,
      );
      const olga = await s.client();
      const off = await s.visit(olga.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: off.booking.id });
      expect(await s.account(olga.id)).toBeNull();
      const offPurchase = await s.purchaseOf({ bookingId: off.booking.id });
      expect(offPurchase.servicesPercent).toBeNull();
      expect(offPurchase.spendAmount.toFixed(2)).toBe('100.00');
      await s.program.save(
        s.brand.id,
        programData({ levels: [{ ...saved.levels[0], servicesPercent: d('10') }] }),
        ACTOR,
        NOW,
      );
      await s.sync({ bookingId: off.booking.id });
      expect(await s.account(olga.id)).toBeNull();
    });
  });

  it('moves the bonuses with the visit to another client, the rule taken again', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const maria = await s.client();
      const olga = await s.client();
      const { booking, order } = await s.visit(maria.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(5);
      await tx.booking.update({ where: { id: booking.id }, data: { clientId: olga.id } });
      await tx.order.update({ where: { id: order.id }, data: { clientId: olga.id } });
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(0);
      expect(await s.balance(olga.id)).toBe(5);
      const purchase = await s.purchaseOf({ bookingId: booking.id });
      expect(purchase.clientId).toBe(olga.id);
      expect(await s.events(BonusesEarned)).toHaveLength(2);
    });
  });

  it('gives WELCOME and REFERRAL for the first visit, refuses over the monthly limit, takes them back', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx, programData({ welcomeBonus: 3, referralBonus: 15, referralMonthlyLimit: 1 }));
      const anna = await s.client();
      const pending = {
        acquisitionSource: 'REFERRAL' as const,
        referredById: anna.id,
        referredAt: NOW,
        referralRewardState: ReferralRewardState.PENDING,
      };
      const maria = await s.client(pending);
      const olga = await s.client(pending);
      const { booking } = await s.visit(maria.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: booking.id });
      await s.sync({ bookingId: booking.id });
      expect(await s.lines(maria.id)).toEqual([
        [LoyaltyEntryKind.EARN, 5, null],
        [LoyaltyEntryKind.WELCOME, 3, null],
      ]);
      expect(await s.lines(anna.id)).toEqual([[LoyaltyEntryKind.REFERRAL, 15, null]]);
      expect((await tx.client.findUniqueOrThrow({ where: { id: maria.id } })).referralRewardState).toBe(
        ReferralRewardState.GRANTED,
      );
      expect((await s.events(BonusesEarned)).map((event) => (event.data as { amount: number }).amount)).toEqual([8]);
      expect((await s.events(ReferralRewarded)).map((event) => event.data)).toEqual([
        expect.objectContaining({ referredClientId: maria.id, amount: 15, balance: 15 }),
      ]);

      // A second visit is not the first one: no second welcome.
      const second = await s.visit(maria.id, [[OrderItemType.SERVICE, 20]], new Date('2026-12-12T10:00:00Z'));
      await s.sync({ bookingId: second.booking.id });
      expect((await s.lines(maria.id)).filter(([kind]) => kind === LoyaltyEntryKind.WELCOME)).toHaveLength(1);

      // Olga in the same month: Anna reached her limit of 1.
      const olgaVisit = await s.visit(olga.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: olgaVisit.booking.id });
      expect((await tx.client.findUniqueOrThrow({ where: { id: olga.id } })).referralRewardState).toBe(
        ReferralRewardState.LIMIT_REACHED,
      );
      expect(await s.balance(anna.id)).toBe(15);

      // Maria's first visit was a mistake: welcome and referral go back by «сколько есть» and move
      // to her first completed visit now, the second one. Anna's forgiven 10 are repaid first.
      await s.spend(anna.id, 10);
      await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.NO_SHOW } });
      await s.sync({ bookingId: booking.id });
      expect((await s.lines(anna.id)).slice(-2)).toEqual([
        [LoyaltyEntryKind.REFERRAL, -5, -15],
        [LoyaltyEntryKind.REFERRAL, 5, 15],
      ]);
      expect((await s.lines(maria.id)).slice(-3)).toEqual([
        [LoyaltyEntryKind.EARN, -5, null],
        [LoyaltyEntryKind.WELCOME, -3, null],
        [LoyaltyEntryKind.WELCOME, 3, null],
      ]);
      expect((await tx.client.findUniqueOrThrow({ where: { id: maria.id } })).referralRewardState).toBe(
        ReferralRewardState.GRANTED,
      );
      await s.sync({ bookingId: booking.id });
      await s.sync({ bookingId: second.booking.id });
      expect(await s.balance(anna.id)).toBe(5);
      expect(await s.balance(maria.id)).toBe(4);
    });
  });

  it('a take-back the balance cannot cover is forgiven on record; completed again nets the reward', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx, programData({ welcomeBonus: 50, referralBonus: 30 }));
      const anna = await s.client();
      const maria = await s.client({
        acquisitionSource: 'REFERRAL',
        referredById: anna.id,
        referredAt: NOW,
        referralRewardState: ReferralRewardState.PENDING,
      });
      const { booking } = await s.visit(maria.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: booking.id });
      expect(await s.balance(maria.id)).toBe(55);
      await s.spend(maria.id, 55);
      await s.spend(anna.id, 30);

      // Nothing left to take: the take-back is still written, all of it forgiven.
      await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.CONFIRMED } });
      await s.sync({ bookingId: booking.id });
      expect((await s.lines(maria.id)).at(-1)).toEqual([LoyaltyEntryKind.WELCOME, 0, -50]);
      expect((await s.lines(anna.id)).at(-1)).toEqual([LoyaltyEntryKind.REFERRAL, 0, -30]);
      expect((await tx.client.findUniqueOrThrow({ where: { id: maria.id } })).referralRewardState).toBe(
        ReferralRewardState.PENDING,
      );
      expect(await s.ledger.referralRewardAmounts([maria.id])).toEqual(new Map());

      // Bonuses the client gets later are never taken for the old reward.
      await s.spend(maria.id, -20);
      await s.spend(anna.id, -20);
      await s.sync({ bookingId: booking.id });
      expect([await s.balance(maria.id), await s.balance(anna.id)]).toEqual([20, 20]);

      // Completed again: the forgiven bonuses are repaid, nothing is added twice.
      await tx.booking.update({ where: { id: booking.id }, data: { status: BookingStatus.COMPLETED } });
      await s.sync({ bookingId: booking.id });
      expect([await s.balance(maria.id), await s.balance(anna.id)]).toEqual([20, 20]);
      expect((await s.lines(maria.id)).at(-1)).toEqual([LoyaltyEntryKind.WELCOME, 0, 50]);
      expect((await s.lines(anna.id)).at(-1)).toEqual([LoyaltyEntryKind.REFERRAL, 0, 30]);
      expect((await tx.client.findUniqueOrThrow({ where: { id: maria.id } })).referralRewardState).toBe(
        ReferralRewardState.GRANTED,
      );
      expect(await s.ledger.referralRewardAmounts([maria.id])).toEqual(new Map([[maria.id, 30]]));
      expect(await s.events(ReferralRewarded)).toHaveLength(1);

      // Partly covered: 20 on the balance, EARN takes 5, WELCOME 15 of 50, 35 forgiven.
      const olga = await s.client();
      const olgaVisit = await s.visit(olga.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: olgaVisit.booking.id });
      await s.spend(olga.id, 35);
      await tx.booking.update({ where: { id: olgaVisit.booking.id }, data: { status: BookingStatus.CONFIRMED } });
      await s.sync({ bookingId: olgaVisit.booking.id });
      expect((await s.lines(olga.id)).at(-1)).toEqual([LoyaltyEntryKind.WELCOME, -15, -50]);
      expect(await s.balance(olga.id)).toBe(0);
      await tx.booking.update({ where: { id: olgaVisit.booking.id }, data: { status: BookingStatus.COMPLETED } });
      await s.sync({ bookingId: olgaVisit.booking.id });
      await s.sync({ bookingId: olgaVisit.booking.id });
      expect((await s.lines(olga.id)).at(-1)).toEqual([LoyaltyEntryKind.WELCOME, 15, 50]);
      const welcome = (await s.lines(olga.id))
        .filter(([kind]) => kind === LoyaltyEntryKind.WELCOME)
        .reduce((sum, [, amount]) => sum + (amount as number), 0);
      expect([welcome, await s.balance(olga.id)]).toEqual([50, 20]);
    });
  });

  it('a first booking made completed with a referrer is the first visit: the reward comes in any event order', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx, programData({ welcomeBonus: 3, referralBonus: 15 }));
      const visits = new ClientAcquisitionReadService(testDb(tx));
      const anna = await s.client();
      /** A manual booking of a new client, completed at once, «Кто порекомендовал» - Anna. */
      const referredVisit = async (clientId: string) => {
        const { booking } = await s.visit(clientId, [[OrderItemType.SERVICE, 100]]);
        await tx.booking.update({
          where: { id: booking.id },
          data: { trafficSource: 'REFERRAL', referredById: anna.id },
        });
        return booking;
      };
      /** What the acquisition projection does for the client's first booking. */
      const project = async (clientId: string) => {
        const first = (await inTransaction(tx, () =>
          visits.firstBooking(clientId),
        ))!;
        await inTransaction(tx, () =>
          s.clients.syncAcquisition(clientId, {
            bookingId: first.id,
            source: first.trafficSource,
            detail: first.trafficSourceDetail,
            acquiredAt: first.createdAt,
            referredById: first.referredById,
          }),
        );
      };
      const state = async (clientId: string) =>
        (await tx.client.findUniqueOrThrow({ where: { id: clientId } })).referralRewardState;
      const pendingEvents = async () =>
        (await s.events(ClientReferralPending)).map((event) => (event.data as { clientId: string }).clientId);

      // The projection first: the completed booking does not make the client «not new».
      const maria = await s.client();
      const mariaVisit = await referredVisit(maria.id);
      await project(maria.id);
      expect(await state(maria.id)).toBe(ReferralRewardState.PENDING);
      await s.sync({ bookingId: mariaVisit.id });
      expect(await state(maria.id)).toBe(ReferralRewardState.GRANTED);
      expect(await s.lines(anna.id)).toEqual([[LoyaltyEntryKind.REFERRAL, 15, null]]);

      // The visit first: WELCOME only; the projection then asks the bonuses to sync the first visit.
      const olga = await s.client();
      const olgaVisit = await referredVisit(olga.id);
      await s.sync({ bookingId: olgaVisit.id });
      expect(await state(olga.id)).toBeNull();
      await project(olga.id);
      expect(await pendingEvents()).toEqual([maria.id, olga.id]);
      await s.syncService.syncFirstVisit(olga.id, { brandId: s.brand.id, actor: ACTOR, now: NOW });
      expect(await state(olga.id)).toBe(ReferralRewardState.GRANTED);
      expect(await s.lines(anna.id)).toEqual([
        [LoyaltyEntryKind.REFERRAL, 15, null],
        [LoyaltyEntryKind.REFERRAL, 15, null],
      ]);
      expect((await s.lines(olga.id)).filter(([kind]) => kind === LoyaltyEntryKind.WELCOME)).toEqual([
        [LoyaltyEntryKind.WELCOME, 3, null],
      ]);
      // A repeat of the projection or of the sync changes nothing.
      await project(olga.id);
      await s.syncService.syncFirstVisit(olga.id, { brandId: s.brand.id, actor: ACTOR, now: NOW });
      expect(await s.balance(anna.id)).toBe(30);
      expect(await pendingEvents()).toHaveLength(2);
    });
  });

  it('a reward taken back from a later visit moves to the first completed visit now', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx, programData({ welcomeBonus: 3, referralBonus: 15 }));
      const anna = await s.client();
      const maria = await s.client({
        acquisitionSource: 'REFERRAL',
        referredById: anna.id,
        referredAt: NOW,
        referralRewardState: ReferralRewardState.PENDING,
      });
      const early = await s.visit(
        maria.id,
        [[OrderItemType.SERVICE, 100]],
        new Date('2026-12-08T10:00:00Z'),
        BookingStatus.CONFIRMED,
      );
      const late = await s.visit(maria.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: late.booking.id });
      // The earlier visit is completed after: the rewards stay with the later one while it stands.
      await tx.booking.update({ where: { id: early.booking.id }, data: { status: BookingStatus.COMPLETED } });
      await s.sync({ bookingId: early.booking.id });
      const rewards = async (kind: LoyaltyEntryKind, clientId: string) =>
        (
          await tx.loyaltyEntry.findMany({
            where: { kind, account: { clientId } },
            orderBy: { createdAt: 'asc' },
            select: { amount: true, purchase: { select: { bookingId: true } } },
          })
        ).map((line) => [line.amount.toNumber(), line.purchase?.bookingId]);
      expect(await rewards(LoyaltyEntryKind.WELCOME, maria.id)).toEqual([[3, late.booking.id]]);

      // The later visit is cancelled: both rewards go to the earlier visit in the same sync.
      await tx.booking.update({ where: { id: late.booking.id }, data: { status: BookingStatus.CANCELLED } });
      await s.sync({ bookingId: late.booking.id });
      expect(await rewards(LoyaltyEntryKind.WELCOME, maria.id)).toEqual([
        [3, late.booking.id],
        [-3, late.booking.id],
        [3, early.booking.id],
      ]);
      expect(await rewards(LoyaltyEntryKind.REFERRAL, anna.id)).toEqual([
        [15, late.booking.id],
        [-15, late.booking.id],
        [15, early.booking.id],
      ]);
      expect((await tx.client.findUniqueOrThrow({ where: { id: maria.id } })).referralRewardState).toBe(
        ReferralRewardState.GRANTED,
      );
      // Repeats in any order change nothing.
      await s.sync({ bookingId: early.booking.id });
      await s.sync({ bookingId: late.booking.id });
      expect([await s.balance(maria.id), await s.balance(anna.id)]).toEqual([8, 15]);
    });
  });

  it('raises the level by a purchase with LEVEL_UP and rolls a mistaken one back', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(
        tx,
        programData({ levels: [level({}), level({ name: 'Серебро', threshold: d('150'), servicesPercent: d('10') })] }),
      );
      const silver = (await s.program.get(s.brand.id, NOW)).program!.levels[1];
      const maria = await s.client();
      const first = await s.visit(maria.id, [[OrderItemType.SERVICE, 100]], new Date('2026-11-10T10:00:00Z'));
      await s.sync({ bookingId: first.booking.id });
      const big = await s.visit(maria.id, [[OrderItemType.SERVICE, 100]]);
      await s.sync({ bookingId: big.booking.id });
      // The purchase that crosses the threshold earns by the level before it: 5%.
      expect(await s.balance(maria.id)).toBe(10);
      let account = (await s.account(maria.id))!;
      expect(account.levelId).toBe(silver.id);
      expect(account.levelReachedOn?.toISOString().slice(0, 10)).toBe('2026-12-13');
      expect(account.levelReviewOn?.toISOString().slice(0, 10)).toBe('2027-12-13');
      // The next one earns by Silver.
      const next = await s.visit(maria.id, [[OrderItemType.SERVICE, 10]], new Date('2026-12-11T10:00:00Z'));
      await s.sync({ bookingId: next.booking.id });
      expect(await s.balance(maria.id)).toBe(11);

      // The big visit was completed by mistake: 110 is below 150, back to the first level.
      await tx.booking.update({ where: { id: big.booking.id }, data: { status: BookingStatus.CONFIRMED } });
      await s.sync({ bookingId: big.booking.id });
      await s.sync({ bookingId: big.booking.id });
      account = (await s.account(maria.id))!;
      expect([account.levelId, account.levelReachedOn, account.levelReviewOn]).toEqual([null, null, null]);
      expect((await s.events(LevelChanged)).map((event) => event.data)).toEqual([
        expect.objectContaining({ fromLevelId: null, toLevelId: silver.id, reason: LevelChangeReason.PURCHASE, notify: true }),
        expect.objectContaining({ fromLevelId: silver.id, toLevelId: null, reason: LevelChangeReason.ROLLBACK, notify: false }),
      ]);
    });
  });

  it('earns on certificate and abonement sales with the switch on, takes back on a refund; off - level sum only', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const maria = await s.client();
      const certificateSale = await s.sale(maria.id, [[OrderItemType.CERTIFICATE, 200]]);
      const certificate = await s.soldAccount(LoyaltyAccountType.CERTIFICATE, certificateSale, maria.id, 200);
      await s.sync({ orderId: certificateSale.id });
      expect(await s.balance(maria.id)).toBe(10);
      const purchase = await s.purchaseOf({ orderId: certificateSale.id });
      expect([purchase.prepaidAmount.toFixed(2), purchase.spendAmount.toFixed(2)]).toEqual(['200.00', '200.00']);

      // Voided with 200.00 back: the 10 go; a void without money would keep them.
      await s.spend(maria.id, 4);
      await tx.loyaltyEntry.create({
        data: {
          accountId: certificate.id,
          kind: LoyaltyEntryKind.VOID,
          amount: -200,
          balanceAfter: 0,
          refundAmount: 200,
          occurredAt: NOW,
          createdByName: 'Анна',
        },
      });
      await s.sync({ orderId: certificateSale.id });
      expect(await s.balance(maria.id)).toBe(0);
      expect((await s.purchaseOf({ orderId: certificateSale.id })).bonusForgiven).toBe(4);

      // An abonement refunded through «Вернуть» (its VOID carries the money back) also takes back.
      const abonementSale = await s.sale(maria.id, [[OrderItemType.ABONEMENT, 100]]);
      const abonement = await s.soldAccount(LoyaltyAccountType.ABONEMENT, abonementSale, maria.id, 5);
      await s.sync({ orderId: abonementSale.id });
      expect(await s.balance(maria.id)).toBe(5);
      await tx.loyaltyEntry.create({
        data: {
          accountId: abonement.id,
          kind: LoyaltyEntryKind.VOID,
          amount: -5,
          balanceAfter: 0,
          refundAmount: 60,
          value: -100,
          occurredAt: NOW,
          createdByName: 'Анна',
        },
      });
      await s.sync({ orderId: abonementSale.id });
      // 40.00 kept by the salon: 2 bonuses stay.
      expect(await s.balance(maria.id)).toBe(2);

      // The switch off: a new sale gives no bonuses, its money still counts for the level.
      const saved = (await s.program.get(s.brand.id, NOW)).program!;
      await s.program.save(
        s.brand.id,
        programData({ earnOnPrepaidSales: false, levels: [{ ...saved.levels[0] }] }),
        ACTOR,
        NOW,
      );
      const offSale = await s.sale(maria.id, [
        [OrderItemType.CERTIFICATE, 200],
        [OrderItemType.PRODUCT, 100],
      ]);
      await s.soldAccount(LoyaltyAccountType.CERTIFICATE, offSale, maria.id, 200);
      await s.sync({ orderId: offSale.id });
      const off = await s.purchaseOf({ orderId: offSale.id });
      expect([off.earnsOnPrepaid, off.bonusTarget, off.spendAmount.toFixed(2)]).toEqual([false, 3, '300.00']);

      // A voided sale stops counting.
      await tx.order.update({ where: { id: offSale.id }, data: { status: OrderStatus.VOIDED } });
      await s.sync({ orderId: offSale.id });
      expect((await s.purchaseOf({ orderId: offSale.id })).active).toBe(false);
      expect(await s.balance(maria.id)).toBe(2);
    });
  });

  it('an abonement visit earns only on what the client paid extra', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const maria = await s.client();
      // The abonement line costs 0, the extra service 40.00.
      const { booking } = await s.visit(maria.id, [
        [OrderItemType.SERVICE, 0],
        [OrderItemType.SERVICE, 40],
      ]);
      await s.sync({ bookingId: booking.id });
      const purchase = await s.purchaseOf({ bookingId: booking.id });
      expect([purchase.spendAmount.toFixed(2), purchase.bonusTarget]).toEqual(['40.00', 2]);
    });
  });

  it('sets «Кто порекомендовал» on a client: checks, pending or not new, cleared by another source', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const anna = await s.client();
      const maria = await s.client();
      const other = await tx.brand.create({ data: { name: 'bonus-purchases other e2e' } });
      const stranger = await tx.client.create({
        data: { brandId: other.id, firstName: 'Чужой', lastName: 'Клиент', phone: '+375330008888' },
      });
      const form = { firstName: 'Мария', lastName: 'Тест', phone: maria.phone };
      const refused = async (dto: Record<string, unknown>) => {
        try {
          await s.clients.update(s.brand.id, maria.id, { ...form, ...dto } as never, ACTOR);
        } catch (error) {
          return (error as { payload?: unknown }).payload;
        }
        return null;
      };
      expect(await refused({ acquisitionSource: 'REFERRAL', referredById: maria.id })).toEqual({ reason: 'SELF' });
      expect(await refused({ acquisitionSource: 'REFERRAL', referredById: stranger.id })).toEqual({ reason: 'OTHER_BRAND' });
      expect(await refused({ acquisitionSource: 'INSTAGRAM', referredById: anna.id })).toEqual({ reason: 'SOURCE' });

      await s.clients.update(s.brand.id, maria.id, { ...form, acquisitionSource: 'REFERRAL', referredById: anna.id } as never, ACTOR);
      let row = await tx.client.findUniqueOrThrow({ where: { id: maria.id } });
      expect([row.referredById, row.referralRewardState]).toEqual([anna.id, ReferralRewardState.PENDING]);

      // After a completed visit a new referrer brings nothing.
      const olga = await s.client();
      await s.visit(maria.id, [[OrderItemType.SERVICE, 10]]);
      await s.clients.update(s.brand.id, maria.id, { ...form, referredById: olga.id } as never, ACTOR);
      row = await tx.client.findUniqueOrThrow({ where: { id: maria.id } });
      expect([row.referredById, row.referralRewardState]).toEqual([olga.id, ReferralRewardState.NOT_NEW]);

      await s.clients.update(s.brand.id, maria.id, { ...form, acquisitionSource: 'VK' } as never, ACTOR);
      row = await tx.client.findUniqueOrThrow({ where: { id: maria.id } });
      expect([row.referredById, row.referredAt, row.referralRewardState]).toEqual([null, null, null]);
    });
  });

  it('two events of one visit synced at once write one accrual', async () => {
    // Committed data: two real transactions race; the brand is removed at the end.
    const brand = await db.brand.create({ data: { name: 'bonus-purchases race e2e' } });
    const location = await db.location.create({
      data: { brandId: brand.id, name: 'Центр', countryCode: 'BY', currency: 'BYN', timezone: 'Europe/Minsk' },
    });
    try {
      const all = services(db as unknown as Prisma.TransactionClient, true);
      await all.program.save(brand.id, programData({ welcomeBonus: 3 }), ACTOR, NOW);
      const client = await db.client.create({
        data: { brandId: brand.id, firstName: 'Гонка', lastName: 'Тест', phone: '+375330009999' },
      });
      const startAt = new Date('2026-12-10T10:00:00Z');
      const booking = await db.booking.create({
        data: {
          number: Math.floor(Math.random() * 1_000_000_000) + 1,
          locationId: location.id,
          clientId: client.id,
          startAt,
          endAt: new Date(startAt.getTime() + 3_600_000),
          status: BookingStatus.COMPLETED,
          channel: BookingChannel.MANUAL,
          clientFirstName: 'Гонка',
          clientLastName: 'Тест',
        },
      });
      await db.order.create({
        data: {
          number: Math.floor(Math.random() * 1_000_000_000) + 1,
          locationId: location.id,
          bookingId: booking.id,
          clientId: client.id,
          currency: 'BYN',
          occurredAt: startAt,
          createdByName: 'Анна',
          items: {
            create: [
              {
                locationId: location.id,
                type: OrderItemType.SERVICE,
                status: OrderItemStatus.CONFIRMED,
                title: 'Стрижка',
                quantity: 1,
                baseUnitPrice: 100,
                listUnitPrice: 100,
                unitPrice: 100,
                lineSubtotal: 100,
                lineTotal: 100,
              },
            ],
          },
        },
      });
      const context = { brandId: brand.id, actor: ACTOR, now: NOW };
      await Promise.all([
        all.syncService.sync({ bookingId: booking.id }, context),
        all.syncService.sync({ bookingId: booking.id }, context),
        all.syncService.sync({ bookingId: booking.id }, context),
      ]);
      const account = await db.loyaltyAccount.findFirstOrThrow({
        where: { brandId: brand.id, clientId: client.id, type: LoyaltyAccountType.BONUS },
        include: { entries: { orderBy: { createdAt: 'asc' } } },
      });
      expect(account.entries.map((entry) => [entry.kind, entry.amount.toNumber()])).toEqual([
        [LoyaltyEntryKind.EARN, 5],
        [LoyaltyEntryKind.WELCOME, 3],
      ]);
      expect(account.balance.toNumber()).toBe(8);
      expect(
        await db.domainEvent.count({ where: { brandId: brand.id, type: BonusesEarned.type } }),
      ).toBe(1);
    } finally {
      await db.loyaltyEntry.deleteMany({ where: { account: { brandId: brand.id } } });
      await db.loyaltyAccount.deleteMany({ where: { brandId: brand.id } });
      await db.loyaltyPurchase.deleteMany({ where: { brandId: brand.id } });
      await db.orderItem.deleteMany({ where: { order: { locationId: location.id } } });
      await db.order.deleteMany({ where: { locationId: location.id } });
      await db.booking.deleteMany({ where: { locationId: location.id } });
      await db.domainEvent.deleteMany({ where: { brandId: brand.id } });
      await db.client.deleteMany({ where: { brandId: brand.id } });
      await db.brand.delete({ where: { id: brand.id } });
    }
  });
});
