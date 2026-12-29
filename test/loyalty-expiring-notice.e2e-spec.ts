import { Logger } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  LoyaltyAccountType,
  LoyaltyEntryKind,
  OrderItemType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { CertificateNoticesService } from '../src/modules/client-notifications/loyalty/services/certificate-notices.service.js';
import { DomainEventInbox } from '../src/modules/domain-events/services/domain-event-inbox.service.js';
import { DomainEventPublisher } from '../src/modules/domain-events/services/domain-event-publisher.service.js';
import { DomainEventTestBus } from '../src/modules/domain-events/testing/domain-event-test-bus.js';
import { LoyaltyExpiryJob } from '../src/modules/loyalty-cabinet/jobs/loyalty-expiry.job.js';
import { CertificateExpiryHandler } from '../src/modules/loyalty-certificates/services/certificate-expiry.handler.js';
import { CertificateExpiring } from '../src/modules/loyalty/events/loyalty.events.js';
import { LoyaltyLedgerFacade } from '../src/modules/loyalty/loyalty-ledger.facade.js';
import { LoyaltyFacade } from '../src/modules/loyalty/loyalty.facade.js';
import { AbonementLedgerService } from '../src/modules/loyalty/services/abonement-ledger.service.js';
import { CertificateLedgerService } from '../src/modules/loyalty/services/certificate-ledger.service.js';
import { LoyaltyAccountsService } from '../src/modules/loyalty/services/loyalty-accounts.service.js';
import { LoyaltyJournalService } from '../src/modules/loyalty/services/loyalty-journal.service.js';
import { PrismaErrorCode } from '../src/shared/database/errors/prisma-error-codes.js';

/**
 * Loyalty dedupe in columns against a real PostgreSQL (docs/refactoring-plan.md, D8, M3, F7): the
 * expiring notice of a certificate goes once per last day (`expiringNoticeFor` in the job's
 * query and under the lock), a rerun is a no-op, an extension tells again; a manual write-off key
 * is unique per account. Needs a migrated database in TEST_DATABASE_URL; everything runs in one
 * transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

/** 13:00 in Minsk; the certificate ends 10 days later. */
const NOW = new Date('2030-01-10T10:00:00.000Z');

describe.skipIf(!url)('loyalty expiring notice on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });

  beforeAll(() => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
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
  function services(tx: Prisma.TransactionClient) {
    const inTx = new Proxy(tx, {
      get: (target, key) =>
        key === '$transaction'
          ? (run: (client: Prisma.TransactionClient) => unknown) => run(tx)
          : key === 'loyaltyAccount'
            ? Object.assign(Object.create(target.loyaltyAccount), {
                fields: db.loyaltyAccount.fields,
              })
            : (target as unknown as Record<PropertyKey, unknown>)[key],
    }) as never;
    const publisher = new DomainEventPublisher({} as never, testDb(db));
    let serial = 0;
    const counters = { next: async () => ++serial } as never;
    const none = {} as never;
    const journal = new LoyaltyJournalService(testDb(db));
    const certificates = new CertificateLedgerService(
      counters,
      journal,
      testDb(db),
    );
    const ledger = new AbonementLedgerService(counters, journal, testDb(db));
    const ledgerFacade = new LoyaltyLedgerFacade(
      journal,
      publisher,
      certificates,
      ledger,
      {} as never,
      testDb(db),
    );
    const loyalty = new LoyaltyFacade(
      ledgerFacade,
      certificates,
      ledger,
      journal,
      new LoyaltyAccountsService(testDb(inTx)),
      none,
      none,
      none,
      none,
      none,
      { get: () => ({ domain: 'https://klendo.by' }) } as never,
      none,
      none,
      none,
      none,
      none,
    );
    const expiry = new LoyaltyExpiryJob(testDb(inTx), ledgerFacade, [
      new CertificateExpiryHandler(
        ledgerFacade,
        { publish: async () => undefined } as never,
        publisher,
      ),
    ]);
    const clientNotifications = {
      queueCertificateSms: vi.fn(async () => ({ id: 'sms' })),
      certificateEmailEnabled: vi.fn(async () => true),
    };
    const notifications = { enqueue: vi.fn(async () => ({ id: 'mail' })) };
    const notices = new CertificateNoticesService(
      testDb(inTx),
      loyalty,
      clientNotifications as never,
      notifications as never,
      { findNames: async () => new Map() } as never,
      new DomainEventInbox(testDb(db)),
    );
    const bus = new DomainEventTestBus(tx, [notices]);
    return { ledger, expiry, bus, clientNotifications };
  }

  async function certificate(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'loyalty-dedupe e2e' } });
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
        phone: '+375290000002',
      },
    });
    const order = await tx.order.create({
      data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: location.id,
        clientId: client.id,
        currency: 'BYN',
        occurredAt: new Date('2029-12-01T10:00:00.000Z'),
        createdByName: 'Anna',
        items: {
          create: {
            locationId: location.id,
            type: OrderItemType.CERTIFICATE,
            title: 'Подарок',
            quantity: 1,
            baseUnitPrice: 50,
            listUnitPrice: 50,
            unitPrice: 50,
            lineSubtotal: 50,
            lineTotal: 50,
          },
        },
      },
      include: { items: true },
    });
    const suffix = Math.random().toString(36).slice(2, 7).toUpperCase();
    return tx.loyaltyAccount.create({
      data: {
        brandId: brand.id,
        type: LoyaltyAccountType.CERTIFICATE,
        clientId: client.id,
        code: `E${suffix}Z`.slice(0, 7),
        serialNumber: 1,
        publicToken: `e2e${suffix}`,
        name: 'Подарок',
        initialAmount: 50,
        balance: 35,
        currency: 'BYN',
        validUntil: new Date('2030-01-20T00:00:00.000Z'),
        timezone: 'Europe/Minsk',
        forServices: true,
        forProducts: true,
        allLocations: true,
        terms: 'terms',
        soldLocationId: location.id,
        orderId: order.id,
        orderItemId: order.items[0].id,
        issuedAt: new Date('2029-12-01T10:00:00.000Z'),
      },
    });
  }

  const expiringOf = (tx: Prisma.TransactionClient, accountId: string) =>
    tx.domainEvent.findMany({
      where: { type: CertificateExpiring.type, subjectId: accountId },
      orderBy: { occurredAt: 'asc' },
    });

  it('tells the client once per last day: the mark, the event and its notice; a rerun is a no-op', async () => {
    await inRolledBackTransaction(async (tx) => {
      const account = await certificate(tx);
      const { expiry, bus, clientNotifications } = services(tx);
      const sentTo = () =>
        clientNotifications.queueCertificateSms.mock.calls.filter(
          (call: unknown[]) => (call[0] as { accountId: string }).accountId === account.id,
        );

      await expiry.runOnce(NOW);
      const marked = await tx.loyaltyAccount.findUniqueOrThrow({
        where: { id: account.id },
      });
      expect(marked.expiringNoticeFor?.toISOString()).toBe(
        '2030-01-20T00:00:00.000Z',
      );
      const [event] = await expiringOf(tx, account.id);
      expect(event.data).toEqual({
        accountId: account.id,
        balance: '35.00',
        validUntil: '2030-01-20',
      });
      expect(event.locationId).toBe(account.soldLocationId);
      await bus.drain();
      expect(sentTo()).toHaveLength(1);

      // The next hour: the query no longer finds it, nothing is published or sent.
      await expiry.runOnce(new Date(NOW.getTime() + 3_600_000));
      expect(await expiringOf(tx, account.id)).toHaveLength(1);
      await bus.drain();
      expect(sentTo()).toHaveLength(1);

      // An extension moves the last day: the client is told about the new one.
      await tx.loyaltyAccount.update({
        where: { id: account.id },
        data: { validUntil: new Date('2030-01-22T00:00:00.000Z') },
      });
      await expiry.runOnce(new Date(NOW.getTime() + 7_200_000));
      const events = await expiringOf(tx, account.id);
      expect(events.map((row) => (row.data as { validUntil: string }).validUntil)).toEqual([
        '2030-01-20',
        '2030-01-22',
      ]);
      await bus.drain();
      expect(sentTo()).toHaveLength(2);
    });
  });

  it('a manual write-off key is unique per account and found by the ledger', async () => {
    await inRolledBackTransaction(async (tx) => {
      const account = await certificate(tx);
      const { ledger } = services(tx);
      const line = {
        accountId: account.id,
        kind: LoyaltyEntryKind.WRITE_OFF,
        amount: 0,
        balanceAfter: 35,
        occurredAt: NOW,
        createdByName: 'Anna',
        idempotencyKey: 'write-off-1',
      };
      expect(
        await inTransaction(tx, () =>
          ledger.writeOffDone(account.id, 'write-off-1'),
        ),
      ).toBe(false);
      await tx.loyaltyEntry.create({ data: line });
      expect(
        await inTransaction(tx, () =>
          ledger.writeOffDone(account.id, 'write-off-1'),
        ),
      ).toBe(true);
      expect(
        await inTransaction(tx, () =>
          ledger.writeOffDone(account.id, 'write-off-2'),
        ),
      ).toBe(false);
      await expect(tx.loyaltyEntry.create({ data: line })).rejects.toMatchObject({
        code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
      });
    });
  });
});
