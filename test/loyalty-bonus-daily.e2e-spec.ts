import { randomUUID } from 'node:crypto';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  LoyaltyPurchaseSource,
  LoyaltyRewardType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { testDb } from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditActor } from '../src/modules/audit/interfaces/audit-actor.interface.js';
import { BonusNoticesService } from '../src/modules/client-notifications/loyalty/services/bonus-notices.service.js';
import { ClientAcquisitionReadService } from '../src/modules/bookings/aggregates/services/client-acquisition-read.service.js';
import { BookingReadService } from '../src/modules/bookings/services/read/booking-read.service.js';
import { ClientsService } from '../src/modules/clients/services/clients.service.js';
import { toMessage } from '../src/modules/domain-events/services/domain-event-relay.service.js';
import { DomainEventInbox } from '../src/modules/domain-events/services/domain-event-inbox.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { LocationService } from '../src/modules/location/services/location.service.js';
import { BonusAdjustmentKind } from '../src/modules/loyalty-bonuses/enums/bonus-adjustment-kind.enum.js';
import { BonusBalanceFilter } from '../src/modules/loyalty-bonuses/enums/bonus-balance-filter.enum.js';
import { BonusAccountOrderBy } from '../src/modules/loyalty-bonuses/enums/bonus-account-order-by.enum.js';
import { BonusSpendScope } from '../src/modules/loyalty-bonuses/enums/bonus-spend-scope.enum.js';
import {
  BonusesAdjusted,
  BonusesExpired,
  BonusesExpiring,
  LevelChanged,
  LevelExpiring,
} from '../src/modules/loyalty-bonuses/events/bonus.events.js';
import { BonusLevelData } from '../src/modules/loyalty-bonuses/interfaces/bonus-level-data.interface.js';
import { BonusProgramData } from '../src/modules/loyalty-bonuses/interfaces/bonus-program-data.interface.js';
import { BonusProgramFacade } from '../src/modules/loyalty-bonuses/program/bonus-program.facade.js';
import { BonusAccountsQuery } from '../src/modules/loyalty-bonuses/services/bonus-accounts.query.js';
import { BonusAdjustmentService } from '../src/modules/loyalty-bonuses/services/bonus-adjustment.service.js';
import { BonusDailyService } from '../src/modules/loyalty-bonuses/services/bonus-daily.service.js';
import { BonusNoticeLocationService } from '../src/modules/loyalty-bonuses/services/bonus-notice-location.service.js';
import { BonusProgramService } from '../src/modules/loyalty-bonuses/services/bonus-program.service.js';
import { BonusReadService } from '../src/modules/loyalty-bonuses/services/bonus-read.service.js';
import { LoyaltyPurchasesService } from '../src/modules/loyalty-bonuses/services/loyalty-purchases.service.js';
import { BonusLedgerFacade } from '../src/modules/loyalty/bonus-ledger.facade.js';
import { LoyaltyFacade } from '../src/modules/loyalty/loyalty.facade.js';
import { BonusAccountsService } from '../src/modules/loyalty/services/bonus-accounts.service.js';
import { BonusLedgerService } from '../src/modules/loyalty/services/bonus-ledger.service.js';
import { LoyaltyJournalService } from '../src/modules/loyalty/services/loyalty-journal.service.js';
import { OrderPersistenceService } from '../src/modules/orders/services/order-persistence.service.js';

/**
 * The daily bonus job, the manual operations, the client notices and the cabinet reads against a
 * real PostgreSQL (docs/loyalty-stage2-api.md, sections 8, 9, 10, 12). Each case seeds a throwaway
 * brand with fake clients in one transaction that is rolled back. The job runs only for that brand;
 * the notice subscriber gets the events of that brand directly, never a bus over the whole table.
 */
const url = process.env.TEST_DATABASE_URL;

const ROLLBACK = new Error('rollback');

/** 15:00 in Minsk on 13 Dec 2026: the expiry (03:00) and the notices (12:00) of today are due. */
const NOW = new Date('2026-12-13T12:00:00.000Z');

const ACTOR: AuditActor = { name: 'Анна', role: AuditActorRole.OWNER };

const d = (value: string | number) => new Prisma.Decimal(value);
const day = (value: string) => new Date(`${value}T00:00:00.000Z`);

describe.skipIf(!url)('loyalty bonus daily job, adjustments, notices and reads on PostgreSQL', () => {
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
        { timeout: 120_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });
  }

  function services(tx: Prisma.TransactionClient) {
    const inTx = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (client: Prisma.TransactionClient) => unknown) => run(tx)
          : (target as unknown as Record<PropertyKey, unknown>)[key],
    }) as never;
    const accounts = new BonusAccountsService(testDb(inTx));
    const loyalty = {
      clearBonusLevels: (ids: string[]) => accounts.clearLevels(ids),
      leveledBonusAccounts: (brandId: string) => accounts.leveled(brandId),
      bonusLevelsOf: (brandId: string, ids: string[]) =>
        accounts.levelsOf(brandId, ids),
      setBonusLevel: (input: never) => accounts.setLevel(input),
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
      getLocalesByIds: async (ids: string[]) =>
        new Map(
          (await tx.location.findMany({ where: { id: { in: ids } } })).map((row) => [
            row.id,
            { timezone: row.timezone, currency: row.currency },
          ]),
        ),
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
    const clients = new ClientsService(
      testDb(inTx),
      publisher,
      new ClientAcquisitionReadService(testDb(inTx)),
    );
    const bookingReads = new BookingReadService(testDb(inTx));
    const noticeLocations = new BonusNoticeLocationService(purchases, clients, {
      findIncludingDeleted: (id: string) =>
        bookingReads.findIncludingDeleted(id),
    } as never);
    const daily = new BonusDailyService(
      testDb(inTx),
      programs,
      program,
      loyalty,
      ledger,
      purchases,
      noticeLocations,
      publisher,
    );
    const clientNotifications = {
      smsReady: vi.fn(async () => true),
      bonusSmsOn: vi.fn(async () => false),
      bonusEmailEnabled: vi.fn(async () => true),
      queueBonusSms: vi.fn(async () => ({ id: randomUUID() })),
    };
    const adjustments = new BonusAdjustmentService(
      testDb(inTx),
      programs,
      program,
      ledger,
      clients,
      clientNotifications as never,
      publisher,
    );
    const notifications = { enqueue: vi.fn(async () => undefined) };
    const notices = new BonusNoticesService(
      testDb(inTx),
      ledger,
      programs,
      clients,
      clientNotifications as never,
      notifications as never,
      locations,
      { pathsByLocation: async () => new Map() } as never,
      new DomainEventInbox(testDb(inTx)),
      { get: () => ({ domain: 'klendo.test' }) } as never,
    );
    const orderReads = new OrderPersistenceService(testDb(inTx), {} as never);
    const ranges = {
      resolveForBrand: async () => ({
        from: new Date('2026-11-30T21:00:00.000Z'),
        to: new Date('2026-12-31T21:00:00.000Z'),
      }),
    };
    const reads = new BonusReadService(
      testDb(inTx),
      new BonusAccountsQuery(testDb(inTx), programs, program),
      programs,
      program,
      ledger,
      purchases,
      clients,
      { lineTitles: (refs: never) => orderReads.lineTitles(refs) } as never,
      clientNotifications as never,
      ranges as never,
    );
    return { program, daily, adjustments, notices, reads, clientNotifications, notifications };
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
    levels: [
      level({}),
      level({
        name: 'Золото',
        threshold: d('500'),
        rewardType: LoyaltyRewardType.DISCOUNT,
        servicesPercent: d('10'),
        productsPercent: d('0'),
      }),
    ],
    ...overrides,
  });

  async function seed(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'bonus-daily e2e' } });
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
    await all.program.save(brand.id, programData(), ACTOR, NOW);
    // On since January: burning counts from the account dates, not from today.
    await tx.loyaltyBonusProgram.update({
      where: { brandId: brand.id },
      data: { enabledAt: new Date('2026-01-01T06:00:00.000Z') },
    });
    const program = await tx.loyaltyBonusProgram.findUniqueOrThrow({
      where: { brandId: brand.id },
      include: { levels: { orderBy: { sortOrder: 'asc' } } },
    });
    const gold = program.levels[1];
    let phone = 0;
    const client = (firstName: string, extra: Partial<Prisma.ClientUncheckedCreateInput> = {}) =>
      tx.client.create({
        data: {
          brandId: brand.id,
          firstName,
          lastName: 'Тест',
          phone: `+37533990${String(++phone).padStart(4, '0')}`,
          email: `bonus-daily-${phone}@example.test`,
          ...extra,
        },
      });
    /** A bonus account with a GRANT line of its balance. */
    const account = async (
      clientId: string,
      balance: number,
      extra: Partial<Prisma.LoyaltyAccountUncheckedCreateInput> = {},
    ) => {
      const row = await tx.loyaltyAccount.create({
        data: {
          brandId: brand.id,
          type: LoyaltyAccountType.BONUS,
          status: LoyaltyAccountStatus.ACTIVE,
          clientId,
          balance,
          currency: 'BYN',
          createdAt: new Date('2026-02-01T09:00:00.000Z'),
          ...extra,
        },
      });
      if (balance > 0)
        await tx.loyaltyEntry.create({
          data: {
            accountId: row.id,
            kind: LoyaltyEntryKind.GRANT,
            amount: balance,
            balanceAfter: balance,
            occurredAt: new Date('2026-02-01T09:00:00.000Z'),
            createdByName: 'Анна',
          },
        });
      return row;
    };
    const purchase = (clientId: string, spend: number, occurredAt: Date) =>
      tx.loyaltyPurchase.create({
        data: {
          brandId: brand.id,
          clientId,
          source: LoyaltyPurchaseSource.ORDER,
          orderId: randomUUID(),
          locationId: location.id,
          occurredAt,
          active: true,
          servicesAmount: spend,
          prepaidAmount: 0,
          productsAmount: 0,
          nonMoneyAmount: 0,
          spendAmount: spend,
        },
      });
    const events = (type: { type: string }) =>
      tx.domainEvent.findMany({
        where: { brandId: brand.id, type: type.type },
        orderBy: [{ occurredAt: 'asc' }, { id: 'asc' }],
      });
    const accountOf = (clientId: string) =>
      tx.loyaltyAccount.findFirstOrThrow({
        where: { brandId: brand.id, clientId, type: LoyaltyAccountType.BONUS },
      });
    return { brand, location, gold, client, account, purchase, events, accountOf, ...all };
  }

  it('burns, reviews and tells once; a second run does nothing', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const burnt = await s.client('Сгорит');
      const soon = await s.client('Скоро');
      const later = await s.client('Позже');
      const reviewed = await s.client('Пересмотр');
      const keeping = await s.client('Продлить');
      // 10 Jun + 180 = 7 Dec: burnt. 20 Jun + 180 = 17 Dec: within 14 days. 1 Nov: in April.
      await s.account(burnt.id, 50, { lastActivityOn: day('2026-06-10') });
      await s.account(soon.id, 40, { lastActivityOn: day('2026-06-20') });
      await s.account(later.id, 30, { lastActivityOn: day('2026-11-01') });
      await s.account(reviewed.id, 0, {
        levelId: s.gold.id,
        levelReachedOn: day('2025-12-10'),
        levelReviewOn: day('2026-12-10'),
      });
      await s.account(keeping.id, 0, {
        levelId: s.gold.id,
        levelReachedOn: day('2025-12-20'),
        levelReviewOn: day('2026-12-20'),
      });
      await s.purchase(keeping.id, 120, new Date('2026-11-01T10:00:00.000Z'));

      const first = await s.daily.runBrand(s.brand.id, NOW);

      expect(first).toEqual({ expired: 1, reviewed: 1, expiringTold: 1, levelExpiringTold: 1 });
      const burntAccount = await s.accountOf(burnt.id);
      expect(burntAccount.balance.toNumber()).toBe(0);
      const expire = await tx.loyaltyEntry.findFirstOrThrow({
        where: { accountId: burntAccount.id, kind: LoyaltyEntryKind.EXPIRE },
      });
      expect([expire.amount.toNumber(), expire.createdByName, expire.reason]).toEqual([
        -50,
        'Автоматически',
        'Не было визитов 180 дней',
      ]);
      expect((await s.events(BonusesExpired)).map((event) => event.data)).toEqual([
        { accountId: burntAccount.id, amount: 50 },
      ]);
      const reviewedAccount = await s.accountOf(reviewed.id);
      expect([reviewedAccount.levelId, reviewedAccount.levelReviewOn]).toEqual([null, null]);
      expect((await s.events(LevelChanged)).map((event) => event.data)).toEqual([
        expect.objectContaining({ fromLevelId: s.gold.id, toLevelId: null, notify: false }),
      ]);
      const soonAccount = await s.accountOf(soon.id);
      expect(soonAccount.expiringNoticeFor).toEqual(day('2026-12-17'));
      const expiring = await s.events(BonusesExpiring);
      expect(expiring.map((event) => [event.data, event.locationId])).toEqual([
        [{ accountId: soonAccount.id, balance: 40, burnOn: '2026-12-17' }, s.location.id],
      ]);
      expect((await s.events(LevelExpiring)).map((event) => event.data)).toEqual([
        expect.objectContaining({ reviewOn: '2026-12-20', keepRemaining: '380.00' }),
      ]);

      const second = await s.daily.runBrand(s.brand.id, NOW);

      expect(second).toEqual({ expired: 0, reviewed: 0, expiringTold: 0, levelExpiringTold: 0 });
      expect(await s.events(BonusesExpiring)).toHaveLength(1);
      expect(await s.events(LevelExpiring)).toHaveLength(1);
    });
  });

  it('the notice goes once on a redelivery and not at all once a visit moved the burn day', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const soon = await s.client('Ольга');
      await s.account(soon.id, 40, { lastActivityOn: day('2026-06-20') });
      await s.daily.runBrand(s.brand.id, NOW);
      const [row] = await s.events(BonusesExpiring);
      const message = toMessage(row) as never;

      await s.notices.onExpiring(message);
      await s.notices.onExpiring(message);

      expect(s.clientNotifications.queueBonusSms).toHaveBeenCalledTimes(1);
      expect(s.clientNotifications.queueBonusSms).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'BONUS_EXPIRING',
          locationId: s.location.id,
          values: {
            balance: '40',
            balanceText: '40 бонусов',
            date: '17.12.2026',
            link: '',
          },
        }),
      );
      expect(s.notifications.enqueue).toHaveBeenCalledTimes(1);

      // A visit moves the burn day: a late copy of the event tells nothing.
      await tx.loyaltyAccount.update({
        where: { id: (await s.accountOf(soon.id)).id },
        data: { lastActivityOn: day('2026-12-12') },
      });
      await s.notices.onExpiring({ ...toMessage(row), id: randomUUID() } as never);
      expect(s.clientNotifications.queueBonusSms).toHaveBeenCalledTimes(1);
    });
  });

  it('grants, deducts no more than the balance, replays a key and refuses a disabled program', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const anna = await s.client('Анна');
      const maria = await s.client('Мария', { phone: '+375339909999' });
      const input = {
        clientIds: [anna.id, maria.id],
        kind: BonusAdjustmentKind.GRANT,
        amount: 100,
        reason: 'Извинения за ожидание',
        notify: true,
        locationId: s.location.id,
        idempotencyKey: randomUUID(),
      };

      const granted = await s.adjustments.adjust(s.brand.id, input, ACTOR, NOW);

      expect(granted).toEqual({
        items: [
          { clientId: anna.id, amount: 100, balance: 100 },
          { clientId: maria.id, amount: 100, balance: 100 },
        ],
        smsQueued: 2,
        smsSkipped: 0,
      });
      expect((await s.events(BonusesAdjusted)).map((event) => event.data)).toEqual([
        expect.objectContaining({ kind: 'GRANT', amount: 100, balance: 100, notify: true }),
        expect.objectContaining({ kind: 'GRANT', amount: 100, balance: 100, notify: true }),
      ]);

      const replay = await s.adjustments.adjust(s.brand.id, input, ACTOR, NOW);
      expect(replay.items).toEqual(granted.items);
      expect(await s.events(BonusesAdjusted)).toHaveLength(2);
      expect((await s.accountOf(anna.id)).balance.toNumber()).toBe(100);

      const deducted = await s.adjustments.adjust(
        s.brand.id,
        { ...input, clientIds: [anna.id], kind: BonusAdjustmentKind.DEDUCT, amount: 130, notify: false, idempotencyKey: randomUUID() },
        ACTOR,
        NOW,
      );
      expect(deducted.items).toEqual([{ clientId: anna.id, amount: 100, balance: 0 }]);
      const deduct = await tx.loyaltyEntry.findFirstOrThrow({
        where: { accountId: (await s.accountOf(anna.id)).id, kind: LoyaltyEntryKind.DEDUCT },
      });
      expect([deduct.amount.toNumber(), deduct.requestedAmount?.toNumber(), deduct.reason]).toEqual([
        -100,
        -130,
        'Извинения за ожидание',
      ]);

      // The SMS of a manual grant goes whatever its switch; no email.
      const [grantEvent] = await s.events(BonusesAdjusted);
      await s.notices.onAdjusted(toMessage(grantEvent) as never);
      expect(s.clientNotifications.queueBonusSms).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'BONUS_EARNED', ignoreSwitch: true }),
      );
      expect(s.notifications.enqueue).not.toHaveBeenCalled();

      await expect(
        s.adjustments.adjust(s.brand.id, { ...input, locationId: randomUUID(), idempotencyKey: randomUUID() }, ACTOR, NOW),
      ).rejects.toMatchObject({ status: 400 });
      await tx.loyaltyBonusProgram.update({ where: { brandId: s.brand.id }, data: { enabled: false } });
      await expect(
        s.adjustments.adjust(s.brand.id, { ...input, idempotencyKey: randomUUID() }, ACTOR, NOW),
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  it('reads the tab, the list, the client card, the journal and the reach', async () => {
    await inRolledBackTransaction(async (tx) => {
      const s = await seed(tx);
      const soon = await s.client('Ольга');
      const rich = await s.client('Богдана', { email: null });
      const gold = await s.client('Злата');
      await s.account(soon.id, 40, { lastActivityOn: day('2026-06-20') });
      await s.account(rich.id, 300, { lastActivityOn: day('2026-12-01') });
      await s.account(gold.id, 0, {
        levelId: s.gold.id,
        levelReachedOn: day('2026-03-01'),
        levelReviewOn: day('2027-03-01'),
      });
      await s.purchase(rich.id, 200, new Date('2026-12-01T10:00:00.000Z'));
      await s.purchase(gold.id, 650, new Date('2026-03-01T10:00:00.000Z'));
      await s.purchase(gold.id, 100, new Date('2026-04-01T10:00:00.000Z'));

      const page = await s.reads.list(s.brand.id, {}, { skip: 0, take: 10 }, NOW);
      expect(page.totalItems).toBe(3);
      expect(page.items.map((item) => [item.row.firstName, item.row.balance, item.row.burnOn])).toEqual([
        ['Богдана', 300, '2027-05-30'],
        ['Ольга', 40, '2026-12-17'],
        ['Злата', 0, null],
      ]);
      expect(page.items[0]).toMatchObject({
        spend12m: '200.00',
        nextLevel: { name: 'Золото', remaining: '300.00' },
        row: { lastVisitDay: '2026-12-01', lastVisitLocationId: s.location.id },
      });
      expect(page.items[1].expiringSoon).toBe(true);
      expect(page.items[2].level?.name).toBe('Золото');

      const expiring = await s.reads.list(
        s.brand.id,
        { balance: BonusBalanceFilter.EXPIRING },
        { skip: 0, take: 10 },
        NOW,
      );
      expect(expiring.items.map((item) => item.row.firstName)).toEqual(['Ольга']);
      const byBurn = await s.reads.list(
        s.brand.id,
        { orderBy: BonusAccountOrderBy.BURN_ON, orderDirection: 'asc' as never },
        { skip: 0, take: 10 },
        NOW,
      );
      expect(byBurn.items.map((item) => item.row.firstName)).toEqual(['Ольга', 'Богдана', 'Злата']);
      const searched = await s.reads.list(s.brand.id, { search: 'злат' }, { skip: 0, take: 10 }, NOW);
      expect(searched.items.map((item) => item.row.firstName)).toEqual(['Злата']);
      const firstLevel = await s.reads.list(
        s.brand.id,
        { levelId: (await tx.loyaltyLevel.findFirstOrThrow({ where: { brandId: s.brand.id, sortOrder: 0 } })).id },
        { skip: 0, take: 10 },
        NOW,
      );
      expect(firstLevel.totalItems).toBe(2);

      const card = await s.reads.clientBonus(s.brand.id, gold.id, NOW);
      expect(card).toMatchObject({
        programEnabled: true,
        balance: 0,
        burnOn: null,
        levelReachedOn: '2026-03-01',
        levelReviewOn: '2027-03-01',
        keepRemaining: '400.00',
        spend12m: '750.00',
        nextLevel: null,
      });
      expect(card.level?.name).toBe('Золото');
      const stranger = await s.client('Новая');
      expect(await s.reads.clientBonus(s.brand.id, stranger.id, NOW)).toMatchObject({
        balance: 0,
        burnOn: null,
        keepRemaining: null,
        nextLevel: { name: 'Золото', threshold: '500.00', remaining: '500.00' },
      });
      await expect(s.reads.clientBonus(randomUUID(), gold.id, NOW)).rejects.toMatchObject({ status: 404 });

      const journal = await s.reads.entries(s.brand.id, rich.id, { page: 1, pageSize: 20 });
      expect(journal.totalItems).toBe(1);
      expect(journal.items[0].row.kind).toBe(LoyaltyEntryKind.GRANT);
      expect(await s.reads.entries(s.brand.id, stranger.id, { page: 1, pageSize: 20 })).toEqual({
        items: [],
        totalItems: 0,
      });

      await s.daily.runBrand(s.brand.id, new Date('2026-12-18T12:00:00.000Z'));
      const summary = await s.reads.summary(s.brand.id, {} as never);
      expect(summary).toEqual({
        outstanding: { amount: 300, clients: 1 },
        earned: 0,
        spent: { amount: 0, payments: 0 },
        expired: { amount: 40, clients: 1 },
      });

      expect(await s.reads.reach(s.brand.id, NOW)).toEqual({
        clients: 2,
        withEmail: 1,
        locations: 1,
        smsLocations: 0,
      });
    });
  });
});
