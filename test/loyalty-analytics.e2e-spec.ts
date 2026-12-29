import { PrismaPg } from '@prisma/adapter-pg';
import {
  LoyaltyAccountStatus,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  PaymentMethod,
  PaymentType,
  Prisma,
  PrismaClient,
} from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../src/shared/database/transactions/testing/test-database.js';
import { BonusSpendScope } from '../src/modules/loyalty-bonuses/enums/bonus-spend-scope.enum.js';
import { SeriesGranularity } from '../src/modules/dashboard/enums/series-granularity.enum.js';
import { CertificateMovement } from '../src/modules/loyalty/interfaces/certificate-movement.interface.js';
import { LoyaltyAnalyticsService } from '../src/modules/loyalty/services/loyalty-analytics.service.js';

/**
 * The raw SQL of the loyalty analytics against a real PostgreSQL (docs/loyalty-stage1-api.md and
 * docs/loyalty-stage3-api.md, section 10): movement, redeemed-here and the revenue adjustment of
 * certificates and abonements across two locations, inside and outside the period. Needs a
 * migrated database in TEST_DATABASE_URL; everything runs in one transaction that is rolled back.
 */
const url = process.env.TEST_DATABASE_URL;

/** Thrown to roll the seeded transaction back. */
const ROLLBACK = new Error('rollback');

/** The period under test: February 2030, UTC. */
const FROM = new Date('2030-02-01T00:00:00.000Z');
const TO = new Date('2030-03-01T00:00:00.000Z');

/** A moment of 2030 in UTC: `at('02-10T10:00')`. */
const at = (moment: string) => new Date(`2030-${moment}:00.000Z`);

const { ISSUE, REDEEM, REDEEM_REVERSAL, REFUND, EXPIRE, EXTEND, VOID, VISIT, VISIT_REVERSAL, WRITE_OFF } =
  LoyaltyEntryKind;

describe.skipIf(!url)('loyalty analytics on PostgreSQL', () => {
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

  /**
   * Two locations of a brand with certificates and abonements. The numbers below are worked out
   * by hand from this seed; see each `it`.
   */
  async function world(tx: Prisma.TransactionClient) {
    const brand = await tx.brand.create({ data: { name: 'loyalty-analytics e2e' } });
    const location = (name: string) =>
      tx.location.create({
        data: {
          brandId: brand.id,
          name,
          countryCode: 'BY',
          currency: 'BYN',
          timezone: 'Europe/Minsk',
        },
      });
    const a = await location('A');
    const b = await location('B');
    const client = await tx.client.create({
      data: { brandId: brand.id, firstName: 'Maria', lastName: 'Test', phone: '+375290000002' },
    });

    let serial = 0;
    /** A sold certificate or abonement with its order and order item. */
    const account = async (
      type: LoyaltyAccountType,
      sold: { id: string },
      options: { soldAt: Date; total: number; orderStatus?: OrderStatus },
    ) => {
      serial += 1;
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: sold.id,
          clientId: client.id,
          currency: 'BYN',
          status: options.orderStatus ?? OrderStatus.ACTIVE,
          occurredAt: options.soldAt,
          createdByName: 'e2e',
          items: {
            create: {
              locationId: sold.id,
              type:
                type === LoyaltyAccountType.CERTIFICATE
                  ? OrderItemType.CERTIFICATE
                  : OrderItemType.ABONEMENT,
              status: OrderItemStatus.CONFIRMED,
              title: 'Sale',
              quantity: 1,
              baseUnitPrice: options.total,
              listUnitPrice: options.total,
              unitPrice: options.total,
              lineSubtotal: options.total,
              lineTotal: options.total,
              occurredAt: options.soldAt,
            },
          },
        },
        include: { items: true },
      });
      const created = await tx.loyaltyAccount.create({
        data: {
          brandId: brand.id,
          type,
          status: LoyaltyAccountStatus.ACTIVE,
          clientId: client.id,
          serialNumber: serial,
          ...(type === LoyaltyAccountType.CERTIFICATE
            ? {
                code: `K${String(serial).padStart(6, '0')}`,
                publicToken: `T${String(serial).padStart(15, '0')}`,
                terms: 'Terms',
                forServices: true,
                forProducts: true,
                allLocations: true,
              }
            : {}),
          name: type === LoyaltyAccountType.CERTIFICATE ? 'Certificate' : 'Abonement',
          initialAmount: options.total,
          balance: 0,
          currency: 'BYN',
          validUntil: new Date('2031-01-01T00:00:00.000Z'),
          timezone: 'Europe/Minsk',
          soldLocationId: sold.id,
          orderId: order.id,
          orderItemId: order.items[0].id,
          issuedAt: options.soldAt,
        },
      });
      return { ...created, saleOrderId: order.id };
    };

    /** A journal line; `loc` is the location the line happened at. */
    const entry = (
      accountId: string,
      kind: LoyaltyEntryKind,
      when: Date,
      line: {
        amount: number;
        value?: number;
        loc?: { id: string };
        paymentId?: string;
        refund?: number;
      },
    ) =>
      tx.loyaltyEntry.create({
        data: {
          accountId,
          kind,
          amount: line.amount,
          value: line.value ?? null,
          balanceAfter: 0,
          locationId: line.loc?.id ?? null,
          paymentId: line.paymentId ?? null,
          refundAmount: line.refund ?? null,
          occurredAt: when,
          createdByName: 'e2e',
        },
      });

    let operations = 0;
    /** A payment record of the order; a certificate payment needs its account. */
    const payment = async (
      orderId: string,
      loc: { id: string },
      type: PaymentType,
      method: PaymentMethod,
      amount: number,
      when: Date,
      extra: { accountId?: string; voidedAt?: Date; bonusSpendScope?: BonusSpendScope } = {},
    ) => {
      operations += 1;
      const operation = await tx.paymentOperation.create({
        data: {
          locationId: loc.id,
          orderId,
          type,
          idempotencyKey: `pay-${operations}`,
          requestHash: 'b'.repeat(64),
          createdByName: 'e2e',
        },
      });
      return tx.payment.create({
        data: {
          operationId: operation.id,
          locationId: loc.id,
          orderId,
          type,
          method,
          amount,
          currency: 'BYN',
          occurredAt: when,
          accountId: extra.accountId ?? null,
          voidedAt: extra.voidedAt ?? null,
          bonusSpendScope: extra.bonusSpendScope ?? null,
          createdByName: 'e2e',
        },
      });
    };

    const CERT = LoyaltyAccountType.CERTIFICATE;
    const ABON = LoyaltyAccountType.ABONEMENT;
    const { PAYMENT } = PaymentType;
    const { CERTIFICATE, CASH } = PaymentMethod;

    // Certificate 1, sold at A before the period; paid, reversed, refunded, burnt and extended in it.
    const c1 = await account(CERT, a, { soldAt: at('01-15T10:00'), total: 100 });
    const p1 = await payment(c1.saleOrderId, a, PAYMENT, CERTIFICATE, 30, at('02-10T10:00'), {
      accountId: c1.id,
    });
    const p2 = await payment(c1.saleOrderId, a, PAYMENT, CERTIFICATE, 20, at('02-12T10:00'), {
      accountId: c1.id,
      voidedAt: at('02-13T10:00'),
    });
    await payment(c1.saleOrderId, a, PaymentType.REFUND, CERTIFICATE, 5, at('02-14T10:00'), {
      accountId: c1.id,
    });
    await payment(c1.saleOrderId, a, PAYMENT, CASH, 500, at('02-11T10:00'));
    await entry(c1.id, ISSUE, at('01-15T10:00'), { amount: 100, loc: a });
    await entry(c1.id, REDEEM, at('02-10T10:00'), { amount: -30, loc: a, paymentId: p1.id });
    await entry(c1.id, REDEEM, at('02-12T10:00'), { amount: -20, loc: a, paymentId: p2.id });
    await entry(c1.id, REDEEM_REVERSAL, at('02-13T10:00'), {
      amount: 20,
      loc: a,
      paymentId: p2.id,
    });
    await entry(c1.id, REFUND, at('02-14T10:00'), { amount: 5, loc: a });
    await entry(c1.id, EXPIRE, at('02-20T10:00'), { amount: -10, loc: a });
    await entry(c1.id, EXTEND, at('02-22T10:00'), { amount: 4, loc: a });

    // Certificate 2, sold at A in the period and voided with 40 paid back.
    const c2 = await account(CERT, a, { soldAt: at('02-05T10:00'), total: 50 });
    await entry(c2.id, ISSUE, at('02-05T10:00'), { amount: 50, loc: a });
    await entry(c2.id, VOID, at('02-25T10:00'), { amount: -50, loc: a, refund: 40 });

    // Certificate 3, sold at A after the period.
    const c3 = await account(CERT, a, { soldAt: at('03-05T10:00'), total: 70 });
    await entry(c3.id, ISSUE, at('03-05T10:00'), { amount: 70, loc: a });

    // Certificate 4, sold at B before the period; paid at A and at B, and once before the period.
    const c4 = await account(CERT, b, { soldAt: at('01-10T10:00'), total: 200 });
    const p4 = await payment(c1.saleOrderId, a, PAYMENT, CERTIFICATE, 60, at('02-15T10:00'), {
      accountId: c4.id,
    });
    const p5 = await payment(c2.saleOrderId, b, PAYMENT, CERTIFICATE, 15, at('02-16T10:00'), {
      accountId: c4.id,
    });
    const p6 = await payment(c3.saleOrderId, a, PAYMENT, CERTIFICATE, 7, at('01-20T10:00'), {
      accountId: c4.id,
    });
    await entry(c4.id, ISSUE, at('01-10T10:00'), { amount: 200, loc: b });
    await entry(c4.id, REDEEM, at('02-15T10:00'), { amount: -60, loc: a, paymentId: p4.id });
    await entry(c4.id, REDEEM, at('02-16T10:00'), { amount: -15, loc: b, paymentId: p5.id });
    await entry(c4.id, REDEEM, at('01-20T10:00'), { amount: -7, loc: a, paymentId: p6.id });

    // Certificate 5, sold at A and voided as a whole: its order is VOIDED.
    const c5 = await account(CERT, a, {
      soldAt: at('02-07T10:00'),
      total: 25,
      orderStatus: OrderStatus.VOIDED,
    });
    await entry(c5.id, ISSUE, at('02-07T10:00'), { amount: 25, loc: a });
    await entry(c5.id, VOID, at('02-08T10:00'), { amount: -25, loc: a, refund: 25 });

    // Certificate 7, sold at A before the period; voided in it with nothing paid back.
    const c7 = await account(CERT, a, { soldAt: at('01-05T10:00'), total: 10 });
    await entry(c7.id, ISSUE, at('01-05T10:00'), { amount: 10, loc: a });
    await entry(c7.id, VOID, at('02-27T10:00'), { amount: -10, loc: a });

    // Certificate 8, sold at B in the period.
    const c8 = await account(CERT, b, { soldAt: at('02-06T10:00'), total: 300 });
    await entry(c8.id, ISSUE, at('02-06T10:00'), { amount: 300, loc: b });

    // Abonement 1, sold at A in the period: visits at A and B, a write-off by hand.
    const ab1 = await account(ABON, a, { soldAt: at('02-03T12:00'), total: 100 });
    await entry(ab1.id, ISSUE, at('02-03T12:00'), { amount: 10, value: 100, loc: a });
    await entry(ab1.id, VISIT, at('02-10T10:00'), { amount: -1, value: -10, loc: a });
    await entry(ab1.id, VISIT, at('02-11T10:00'), { amount: -1, value: -10, loc: b });
    await entry(ab1.id, VISIT_REVERSAL, at('02-12T10:00'), { amount: 1, value: 10, loc: b });
    await entry(ab1.id, WRITE_OFF, at('02-13T10:00'), { amount: -2, value: -20, loc: a });

    // Abonement 2, sold at A before the period; a visit before it, a visit and a void in it.
    const ab2 = await account(ABON, a, { soldAt: at('01-05T10:00'), total: 60 });
    await entry(ab2.id, ISSUE, at('01-05T10:00'), { amount: 6, value: 60, loc: a });
    await entry(ab2.id, VISIT, at('01-10T10:00'), { amount: -1, value: -10, loc: a });
    await entry(ab2.id, VISIT, at('02-15T10:00'), { amount: -1, value: -10, loc: a });
    await entry(ab2.id, VOID, at('02-18T10:00'), { amount: -4, value: -40, loc: a, refund: 30 });

    // Abonement 3, sold at B in the period; visits at A, two of them on the borders.
    const ab3 = await account(ABON, b, { soldAt: at('02-06T10:00'), total: 80 });
    await entry(ab3.id, ISSUE, at('02-06T10:00'), { amount: 10, value: 80, loc: b });
    await entry(ab3.id, VISIT, at('02-16T10:00'), { amount: -1, value: -8, loc: a });
    await entry(ab3.id, VISIT, at('02-01T00:00'), { amount: -1, value: -3, loc: a });
    await entry(ab3.id, VISIT, at('03-01T00:00'), { amount: -1, value: -99, loc: a });

    // Abonement 4, sold at A and voided as a whole.
    const ab4 = await account(ABON, a, {
      soldAt: at('02-07T10:00'),
      total: 40,
      orderStatus: OrderStatus.VOIDED,
    });
    await entry(ab4.id, ISSUE, at('02-07T10:00'), { amount: 4, value: 40, loc: a });
    await entry(ab4.id, VOID, at('02-08T10:00'), { amount: -4, value: -40, loc: a, refund: 40 });

    // Abonement 5, sold at A after the period.
    const ab5 = await account(ABON, a, { soldAt: at('03-03T10:00'), total: 90 });
    await entry(ab5.id, ISSUE, at('03-03T10:00'), { amount: 9, value: 90, loc: a });

    // Abonement 6, sold at A late on Feb 9 UTC (Feb 10 in Minsk); 12 of it burnt.
    const ab6 = await account(ABON, a, { soldAt: at('02-09T22:30'), total: 30 });
    await entry(ab6.id, ISSUE, at('02-09T22:30'), { amount: 3, value: 30, loc: a });
    await entry(ab6.id, EXPIRE, at('02-20T10:00'), { amount: -1, value: -12, loc: a });

    // An abonement item that is still a draft is no sale.
    await tx.order.create({
      data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
        locationId: a.id,
        currency: 'BYN',
        occurredAt: at('02-12T10:00'),
        createdByName: 'e2e',
        items: {
          create: {
            locationId: a.id,
            type: OrderItemType.ABONEMENT,
            status: OrderItemStatus.DRAFT,
            title: 'Draft',
            quantity: 1,
            baseUnitPrice: 999,
            listUnitPrice: 999,
            unitPrice: 999,
            lineSubtotal: 999,
            lineTotal: 999,
            occurredAt: at('02-12T10:00'),
          },
        },
      },
    });

    const service = new LoyaltyAnalyticsService(testDb(tx));
    const range = (loc: { id: string }) => ({ locationId: loc.id, from: FROM, to: TO });
    return { a, b, brand, client, service, range, account, entry, payment };
  }

  /** Movement columns as plain two-digit strings. */
  const plain = (movement: CertificateMovement) =>
    Object.fromEntries(Object.entries(movement).map(([key, value]) => [key, value.toFixed(2)]));

  it('certificate movement: balance at the borders and what moved, per location', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // A: opening 100 + 10 (certificates 1 and 7); sold 50; redeemed 30 + 20 - 20 - 5; burnt
      // 10 - 4 extended; voided 50 + 10, of it 40 paid back (certificate 2). Closing 69 is the
      // balance of certificate 1 alone.
      expect(
        plain(await inTransaction(tx, () => w.service.movement(w.range(w.a)))),
      ).toEqual({
        opening: '110.00',
        sold: '50.00',
        redeemed: '25.00',
        expired: '6.00',
        voided: '20.00',
        refunded: '40.00',
        refundedMoney: '40.00',
        closing: '69.00',
      });
      // B: certificate 4 is 200 - 7 before the period and 60 + 15 paid in it; certificate 8 sold.
      expect(
        plain(await inTransaction(tx, () => w.service.movement(w.range(w.b)))),
      ).toEqual({
        opening: '193.00',
        sold: '300.00',
        redeemed: '75.00',
        expired: '0.00',
        voided: '0.00',
        refunded: '0.00',
        refundedMoney: '0.00',
        closing: '418.00',
      });
    });
  });

  it('abonement movement: money of the abonements sold at the location', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // A: opening 60 - 10 (abonement 2); sold 100 + 30; redeemed 10 + 10 - 10 + 20 + 10;
      // burnt 12; voided 40, of it 30 paid back. Closing 88 = 70 + 0 + 18. The voided sale (4) and the sale after
      // the period (5) are in no column.
      expect(
        plain(
          await inTransaction(tx, () =>
            w.service.abonementMovement(w.range(w.a)),
          ),
        ),
      ).toEqual({
        opening: '50.00',
        sold: '130.00',
        redeemed: '40.00',
        expired: '12.00',
        voided: '10.00',
        refunded: '30.00',
        refundedMoney: '30.00',
        closing: '88.00',
      });
      // B: abonement 3, visits taken at A count for the seller; the visit on `to` does not.
      expect(
        plain(
          await inTransaction(tx, () =>
            w.service.abonementMovement(w.range(w.b)),
          ),
        ),
      ).toEqual({
        opening: '0.00',
        sold: '80.00',
        redeemed: '11.00',
        expired: '0.00',
        voided: '0.00',
        refunded: '0.00',
        refundedMoney: '0.00',
        closing: '69.00',
      });
    });
  });

  it('an abonement refunded more than its value left closes only that value', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // Sold at B for 100, 70 of it used, the rest 30 voided with the whole price back.
      const ab = await w.account(LoyaltyAccountType.ABONEMENT, w.b, { soldAt: at('02-03T10:00'), total: 100 });
      await w.entry(ab.id, ISSUE, at('02-03T10:00'), { amount: 10, value: 100, loc: w.b });
      await w.entry(ab.id, VISIT, at('02-05T10:00'), { amount: -7, value: -70, loc: w.b });
      await w.entry(ab.id, VOID, at('02-20T10:00'), { amount: -3, value: -30, loc: w.b, refund: 100 });

      const movement = await inTransaction(tx, () =>
        w.service.abonementMovement(w.range(w.b)),
      );

      expect(movement.refunded.toFixed(2)).toBe('30.00');
      expect(movement.refundedMoney.toFixed(2)).toBe('100.00');
      expect(movement.voided.toFixed(2)).toBe('0.00');
    });
  });

  it('redeemedHere: certificate payments at the location, whoever sold the certificate', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // A: -30 -20 +20 +5 on certificate 1 and -60 on certificate 4; the January payment of 7
      // is out. Payments not reversed: 30 and 60 (the 20 was reversed).
      const here = await inTransaction(tx, () =>
        w.service.redeemedHere(w.range(w.a)),
      );
      expect(here.amount.toFixed(2)).toBe('85.00');
      expect(here.paymentsCount).toBe(2);
      const there = await inTransaction(tx, () =>
        w.service.redeemedHere(w.range(w.b)),
      );
      expect(there.amount.toFixed(2)).toBe('15.00');
      expect(there.paymentsCount).toBe(1);
    });
  });

  it('abonementRedeemedHere: visits and write-offs at the location, any abonement', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // A: 10 + 20 (abonement 1), 10 (abonement 2), 8 + 3 (abonement 3, the one on `from` is in,
      // the one on `to` is out); 1 + 2 + 1 + 1 + 1 visits.
      const here = await inTransaction(tx, () =>
        w.service.abonementRedeemedHere(w.range(w.a)),
      );
      expect(here.value.toFixed(2)).toBe('51.00');
      expect(here.visits).toBe(6);
      // B: a visit of 10 and its reversal cancel out.
      const there = await inTransaction(tx, () =>
        w.service.abonementRedeemedHere(w.range(w.b)),
      );
      expect(there.value.toFixed(2)).toBe('0.00');
      expect(there.visits).toBe(0);
    });
  });

  it('revenue: sales minus certificate payments minus money paid back at a void', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      // A: sales 50 (certificate 2) + 100 + 30 (abonements 1 and 6); certificate payments
      // 30 + 60 - 5 (the voided 20, cash, B and January ones are out); paid back 40 + 30.
      // 180 - 85 - 70 = 25. A void with no money back, voided sales and the draft add nothing.
      expect(
        (
          await inTransaction(tx, () => w.service.revenue(w.range(w.a)))
        ).toFixed(2),
      ).toBe('25.00');
      // B: sales 300 + 80, payment 15.
      expect(
        (
          await inTransaction(tx, () => w.service.revenue(w.range(w.b)))
        ).toFixed(2),
      ).toBe('365.00');
    });
  });

  it('bonus payments are no revenue, like certificate payments; their block counts them apart', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const bonus = await tx.loyaltyAccount.create({
        data: {
          brandId: w.brand.id,
          type: LoyaltyAccountType.BONUS,
          status: LoyaltyAccountStatus.ACTIVE,
          clientId: w.client.id,
          balance: 0,
          currency: 'BYN',
        },
      });
      const order = await tx.order.create({
        data: {
          number: Math.floor(Math.random() * 1000000000) + 1,
          locationId: w.a.id,
          clientId: w.client.id,
          currency: 'BYN',
          occurredAt: at('02-20T10:00'),
          createdByName: 'e2e',
        },
      });
      const paid = await w.payment(order.id, w.a, PaymentType.PAYMENT, PaymentMethod.BONUS, 12, at('02-20T10:00'), {
        accountId: bonus.id,
        bonusSpendScope: BonusSpendScope.SERVICES,
      });
      const refund = await w.payment(order.id, w.a, PaymentType.REFUND, PaymentMethod.BONUS, 2, at('02-21T10:00'), {
        accountId: bonus.id,
      });
      await w.entry(bonus.id, LoyaltyEntryKind.REDEEM, at('02-20T10:00'), { amount: -12, loc: w.a, paymentId: paid.id });
      await w.entry(bonus.id, LoyaltyEntryKind.REFUND, at('02-21T10:00'), { amount: 2, loc: w.a, paymentId: refund.id });

      // 25 of the certificate case minus bonuses 12 - 2.
      expect(
        (
          await inTransaction(tx, () => w.service.revenue(w.range(w.a)))
        ).toFixed(2),
      ).toBe('15.00');
      const spent = await inTransaction(tx, () =>
        w.service.redeemedHere(w.range(w.a), LoyaltyAccountType.BONUS),
      );
      expect([spent.amount.toFixed(2), spent.paymentsCount]).toEqual(['10.00', 1]);
      // The certificate figure does not count bonuses.
      expect(
        (
          await inTransaction(tx, () => w.service.redeemedHere(w.range(w.a)))
        ).amount.toFixed(2),
      ).toBe('85.00');
    });
  });

  it('revenueSeries: the same adjustment per local day, empty days absent', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      const rows = await inTransaction(tx, () =>
        w.service.revenueSeries({
          ...w.range(w.a),
          granularity: SeriesGranularity.DAY,
          timezone: 'Europe/Minsk',
        }),
      );
      // Minsk is UTC+3, so a day starts at 21:00 UTC of the day before. Abonement 6 (22:30 UTC
      // on Feb 9) falls on Feb 10 with the payment of 30: 30 - 30 = 0.
      expect(rows.map((row) => [row.bucket.toISOString(), row.revenue.toFixed(2)])).toEqual([
        ['2030-02-02T21:00:00.000Z', '100.00'],
        ['2030-02-04T21:00:00.000Z', '50.00'],
        ['2030-02-09T21:00:00.000Z', '0.00'],
        ['2030-02-13T21:00:00.000Z', '5.00'],
        ['2030-02-14T21:00:00.000Z', '-60.00'],
        ['2030-02-17T21:00:00.000Z', '-30.00'],
        ['2030-02-24T21:00:00.000Z', '-40.00'],
      ]);
      const total = rows.reduce((sum, row) => sum.plus(row.revenue), new Prisma.Decimal(0));
      expect(total.toFixed(2)).toBe('25.00');

      const months = await inTransaction(tx, () =>
        w.service.revenueSeries({
          ...w.range(w.a),
          granularity: SeriesGranularity.MONTH,
          timezone: 'Europe/Minsk',
        }),
      );
      expect(months.map((row) => [row.bucket.toISOString(), row.revenue.toFixed(2)])).toEqual([
        ['2030-01-31T21:00:00.000Z', '25.00'],
      ]);
    });
  });

  it('a deleted location has no figures', async () => {
    await inRolledBackTransaction(async (tx) => {
      const w = await world(tx);
      await tx.location.update({ where: { id: w.a.id }, data: { deletedAt: at('02-28T00:00') } });
      const range = w.range(w.a);
      const empty = {
        opening: '0.00',
        sold: '0.00',
        redeemed: '0.00',
        expired: '0.00',
        voided: '0.00',
        refunded: '0.00',
        refundedMoney: '0.00',
        closing: '0.00',
      };
      expect(
        plain(await inTransaction(tx, () => w.service.movement(range))),
      ).toEqual(empty);
      expect(
        plain(
          await inTransaction(tx, () => w.service.abonementMovement(range)),
        ),
      ).toEqual(empty);
      expect(
        (await inTransaction(tx, () => w.service.redeemedHere(range)))
          .paymentsCount,
      ).toBe(0);
      expect(
        (await inTransaction(tx, () => w.service.abonementRedeemedHere(range)))
          .visits,
      ).toBe(0);
      expect(
        (await inTransaction(tx, () => w.service.revenue(range))).toFixed(2),
      ).toBe('0.00');
    });
  });
});
