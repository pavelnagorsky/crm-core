import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  OrderItemStatus,
  OrderItemType,
  PaymentMethod,
  PaymentType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import { inTransaction } from '../src/shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { PaymentsFacade } from '../src/modules/payments/payments.facade.js';
import { PaymentLedgerService } from '../src/modules/payments/services/payment-ledger.service.js';

/**
 * The refund method is derived, never asked (owner decision 2026-12-06): a refund goes back the
 * way the order was paid - certificates first, then card up to the card paid net, then cash -
 * and the preview gives the same split. Real ledger and loyalty journal on PostgreSQL inside a
 * transaction that is rolled back; the app runs as API only.
 */
const url = process.env.TEST_DATABASE_URL;
const ROLLBACK = new Error('rollback');
const actor = { name: 'e2e возврат', role: AuditActorRole.OWNER };
const d = (value: string | number) => new Prisma.Decimal(value);

describe.skipIf(!url)('refund split on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let ledger: PaymentLedgerService;
  let payments: PaymentsFacade;
  const appRole = process.env.APP_ROLE;

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    ledger = app.get(PaymentLedgerService, { strict: false });
    payments = app.get(PaymentsFacade, { strict: false });
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await db.$disconnect();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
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

  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'refund-split e2e' } });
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
      data: { brandId: brand.id, firstName: 'Maria', lastName: 'Test', phone: '+375290000032' },
    });
    const now = new Date();
    /** A sale of one product for `total`. */
    const sale = (total: number) =>
      tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: location.id,
          clientId: client.id,
          currency: 'BYN',
          occurredAt: now,
          totalAmount: total,
          createdByName: actor.name,
          items: {
            create: {
              locationId: location.id,
              type: OrderItemType.PRODUCT,
              status: OrderItemStatus.CONFIRMED,
              title: 'Шампунь',
              quantity: 1,
              baseUnitPrice: total,
              listUnitPrice: total,
              unitPrice: total,
              lineSubtotal: total,
              lineTotal: total,
              confirmedAt: now,
              occurredAt: now,
            },
          },
        },
      });
    let keys = 0;
    /** A payment operation of the order with these parts. */
    const pay = async (
      orderId: string,
      parts: { method: PaymentMethod; amount: number; accountId?: string }[],
    ) => {
      keys += 1;
      return tx.paymentOperation.create({
        data: {
          locationId: location.id,
          orderId,
          type: PaymentType.PAYMENT,
          idempotencyKey: `pay-${keys}`,
          requestHash: 'b'.repeat(64),
          createdByName: actor.name,
          payments: {
            create: parts.map((part) => ({
              locationId: location.id,
              orderId,
              type: PaymentType.PAYMENT,
              method: part.method,
              amount: part.amount,
              accountId: part.accountId ?? null,
              currency: 'BYN',
              occurredAt: now,
              createdByName: actor.name,
            })),
          },
        },
        include: { payments: true },
      });
    };
    const refund = (orderId: string, amount: string) =>
      inTransaction(tx, () =>
        ledger.refund({
          locationId: location.id,
          orderId,
          bookingId: null,
          currency: 'BYN',
          amount: d(amount),
          occurredAt: now,
          reason: 'Не подошёл',
          idempotencyKey: `refund-${(keys += 1)}`,
          requestHash: 'c'.repeat(64),
          orderReturnId: null,
          actor,
        }),
      );
    return { brand, location, client, sale, pay, refund, now };
  }

  const parts = (records: readonly { method: PaymentMethod; amount: Prisma.Decimal; accountId: string | null }[]) =>
    records.map((record) => [record.method, record.accountId, record.amount.toFixed(2)]);

  it('30 cash + 30 card, refund 50: 30 to the card and 20 in cash; no more than was paid', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const order = await w.sale(60);
      await w.pay(order.id, [
        { method: PaymentMethod.CASH, amount: 30 },
        { method: PaymentMethod.CARD, amount: 30 },
      ]);

      const preview = await inTransaction(tx, () =>
        payments.refundSplit(order.id, d('50')),
      );
      expect(parts(preview.parts.map((part) => ({ ...part, accountId: part.accountId ?? null })))).toEqual([
        [PaymentMethod.CARD, null, '30.00'],
        [PaymentMethod.CASH, null, '20.00'],
      ]);
      expect(preview.refundable.toFixed(2)).toBe('60.00');

      const change = await w.refund(order.id, '50');
      expect(parts(change.operation.payments)).toEqual(
        expect.arrayContaining([
          [PaymentMethod.CARD, null, '30.00'],
          [PaymentMethod.CASH, null, '20.00'],
        ]),
      );
      expect(change.operation.payments).toHaveLength(2);

      // 10.00 is left, all of it cash.
      const left = await inTransaction(tx, () =>
        payments.refundSplit(order.id, d('10')),
      );
      expect(parts(left.parts.map((part) => ({ ...part, accountId: null })))).toEqual([
        [PaymentMethod.CASH, null, '10.00'],
      ]);
      await expect(w.refund(order.id, '10.01')).rejects.toMatchObject({
        errorCode: 'PAYMENT_REFUND_EXCEEDS_PAID',
        payload: { paidAmount: '10.00' },
      });
    });
  });

  it('a refund the domain caps never gets 409: unmarked sale - no record; half-marked - only the marked part', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const command = (orderId: string) => ({
        locationId: w.location.id,
        orderId,
        bookingId: null,
        currency: 'BYN',
        amount: d('50'),
        occurredAt: w.now,
        reason: 'Не подошёл',
        idempotencyKey: `marked-${orderId}`,
        requestHash: 'e'.repeat(64),
        orderReturnId: null,
        actor,
      });

      const unmarked = await w.sale(60);
      const preview = await inTransaction(tx, () =>
        payments.refundSplit(unmarked.id, d('50')),
      );
      expect(preview.parts).toEqual([]);
      expect(preview.unmarked.toFixed(2)).toBe('50.00');
      await expect(
        inTransaction(tx, () => payments.refundMarked(command(unmarked.id))),
      ).resolves.toBeNull();
      expect(await tx.paymentOperation.count({ where: { orderId: unmarked.id } })).toBe(0);

      const half = await w.sale(60);
      await w.pay(half.id, [{ method: PaymentMethod.CARD, amount: 30 }]);
      const change = await inTransaction(tx, () =>
        payments.refundMarked(command(half.id)),
      );
      expect(parts(change!.operation.payments)).toEqual([[PaymentMethod.CARD, null, '30.00']]);
      expect(
        (
          await inTransaction(tx, () => payments.refundSplit(half.id, d('20')))
        ).unmarked.toFixed(2),
      ).toBe('20.00');
    });
  });

  it('a sale paid partly by a certificate: its part goes back to the certificate, the rest in cash', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // The certificate: 100.00 sold earlier, 40.00 of it spent on this sale.
      const certificateSale = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: w.location.id,
          currency: 'BYN',
          occurredAt: w.now,
          createdByName: actor.name,
          items: {
            create: {
              locationId: w.location.id,
              type: OrderItemType.CERTIFICATE,
              status: OrderItemStatus.CONFIRMED,
              title: 'Сертификат',
              quantity: 1,
              baseUnitPrice: 100,
              listUnitPrice: 100,
              unitPrice: 100,
              lineSubtotal: 100,
              lineTotal: 100,
              occurredAt: w.now,
            },
          },
        },
        include: { items: true },
      });
      const certificate = await tx.loyaltyAccount.create({
        data: {
          brandId: w.brand.id,
          type: LoyaltyAccountType.CERTIFICATE,
          status: LoyaltyAccountStatus.ACTIVE,
          clientId: w.client.id,
          serialNumber: 1,
          code: 'RSPLIT1',
          publicToken: 'RSPLIT1000000000',
          terms: 'Terms',
          forServices: true,
          forProducts: true,
          allLocations: true,
          name: 'Сертификат',
          initialAmount: 100,
          balance: 60,
          currency: 'BYN',
          validUntil: new Date('2031-01-01T00:00:00.000Z'),
          timezone: 'Europe/Minsk',
          soldLocationId: w.location.id,
          orderId: certificateSale.id,
          orderItemId: certificateSale.items[0].id,
          issuedAt: w.now,
        },
      });
      await tx.loyaltyEntry.create({
        data: {
          accountId: certificate.id,
          kind: LoyaltyEntryKind.ISSUE,
          amount: 100,
          balanceAfter: 100,
          locationId: w.location.id,
          occurredAt: w.now,
          createdByName: actor.name,
        },
      });
      const order = await w.sale(60);
      const paid = await w.pay(order.id, [
        { method: PaymentMethod.CERTIFICATE, amount: 40, accountId: certificate.id },
        { method: PaymentMethod.CASH, amount: 20 },
      ]);
      await tx.loyaltyEntry.create({
        data: {
          accountId: certificate.id,
          kind: LoyaltyEntryKind.REDEEM,
          amount: -40,
          balanceAfter: 60,
          locationId: w.location.id,
          orderId: order.id,
          paymentId: paid.payments.find((row) => row.method === PaymentMethod.CERTIFICATE)!.id,
          occurredAt: w.now,
          createdByName: actor.name,
        },
      });

      const change = await w.refund(order.id, '50');
      expect(parts(change.operation.payments)).toEqual(
        expect.arrayContaining([
          [PaymentMethod.CERTIFICATE, certificate.id, '40.00'],
          [PaymentMethod.CASH, null, '10.00'],
        ]),
      );
      expect(change.operation.payments).toHaveLength(2);
      const after = await tx.loyaltyAccount.findUniqueOrThrow({ where: { id: certificate.id } });
      expect(after.balance.toFixed(2)).toBe('100.00');
      const refunds = await tx.loyaltyEntry.findMany({
        where: { accountId: certificate.id, kind: LoyaltyEntryKind.REFUND },
      });
      expect(refunds.map((row) => row.amount.toFixed(2))).toEqual(['40.00']);
    });
  });
});
