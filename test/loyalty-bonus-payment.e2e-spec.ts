import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BonusSpendScope,
  LoyaltyAccountType,
  LoyaltyEntryKind,
  PaymentMethod,
  PaymentTrackingMode,
  PaymentType,
  PrismaClient,
  ProductUnit,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { OrderPaymentsFacade } from '../src/modules/orders/order-payments.facade.js';
import { OrderCreationService } from '../src/modules/orders/services/order-creation.service.js';
import { OrderProductTransitionService } from '../src/modules/orders/services/order-product-transition.service.js';
import { PaymentInputMethod } from '../src/modules/payments/enums/payment-input-method.enum.js';
import { BookingSelectionService } from '../src/modules/bookings/services/booking-selection.service.js';
import { OrderReturnService } from '../src/modules/orders/services/order-return.service.js';
import { PhoneTokenService } from '../src/modules/phone-verification/services/phone-token.service.js';
import { PayrollSourceSyncService } from '../src/modules/payroll-sync/services/payroll-source-sync.service.js';

/**
 * Paying with bonuses against the real database (docs/loyalty-stage2-api.md, section 6): the
 * limit of the program by bonusSpendScope, two payments racing for one balance, replace, void and
 * refund giving bonuses back, payment tracking off. The race must commit side by side, so the
 * spec writes real rows: its own brand, location, client and untracked product, removed in
 * afterAll with everything sold. Never borrow an existing brand. The app runs as API only, so no
 * relay picks up the events (no accrual on the sales).
 */
const url = process.env.TEST_DATABASE_URL;
const actor = { name: 'e2e оплата бонусами', role: AuditActorRole.OWNER };
const MARK = `e2e-bonus-payment-${randomUUID().slice(0, 8)}`;

interface Fixture {
  brandId: string;
  locationId: string;
  clientId: string;
  productId: string;
  accountId: string;
  staffId: string;
}

describe.skipIf(!url)('paying with bonuses on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let creation: OrderCreationService;
  let transitions: OrderProductTransitionService;
  let orderPayments: OrderPaymentsFacade;
  let payroll: PayrollSourceSyncService;
  let returns: OrderReturnService;
  let selection: BookingSelectionService;
  let phoneTokens: PhoneTokenService;
  let fixture: Fixture | null = null;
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
    creation = app.get(OrderCreationService);
    transitions = app.get(OrderProductTransitionService);
    orderPayments = app.get(OrderPaymentsFacade);
    payroll = app.get(PayrollSourceSyncService, { strict: false });
    returns = app.get(OrderReturnService, { strict: false });
    selection = app.get(BookingSelectionService, { strict: false });
    phoneTokens = app.get(PhoneTokenService, { strict: false });

    const brand = await db.brand.create({ data: { name: MARK } });
    const location = await db.location.create({
      data: {
        brandId: brand.id,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const client = await db.client.create({
      data: {
        brandId: brand.id,
        firstName: 'Тест',
        lastName: 'Бонусы',
        phone: '+375290000077',
      },
    });
    const product = await db.product.create({
      data: {
        brandId: brand.id,
        name: `${MARK} товар`,
        unit: ProductUnit.PIECE,
        locations: {
          create: {
            locationId: location.id,
            retailPrice: '10.00',
            trackInventory: false,
          },
        },
      },
    });
    await db.loyaltyBonusProgram.create({
      data: {
        brandId: brand.id,
        enabled: true,
        enabledAt: new Date(),
        countPurchasesFrom: new Date('2026-01-01'),
        maxPaymentPercent: 50,
        bonusSpendScope: BonusSpendScope.SERVICES_AND_PRODUCTS,
        welcomeBonus: 0,
        referralBonus: 0,
      },
    });
    const account = await db.loyaltyAccount.create({
      data: {
        brandId: brand.id,
        type: LoyaltyAccountType.BONUS,
        clientId: client.id,
        balance: 0,
        currency: 'BYN',
      },
    });
    const staff = await db.staff.create({
      data: {
        kind: 'PERSON',
        locationId: location.id,
        name: 'Анна Тест',
        email: `${MARK}@example.invalid`,
      },
    });
    fixture = {
      staffId: staff.id,
      brandId: brand.id,
      locationId: location.id,
      clientId: client.id,
      productId: product.id,
      accountId: account.id,
    };
  }, 120_000);

  afterAll(async () => {
    await remove();
    await app?.close();
    await db.$disconnect();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  /** Everything of the spec brand: journal, entries, events, history, orders, then the brand. */
  async function remove(): Promise<void> {
    const current = fixture;
    if (!current) return;
    const ids = (
      await db.order.findMany({
        where: { locationId: current.locationId },
        select: { id: true },
      })
    ).map((row) => row.id);
    await db.$transaction(async (tx) => {
      await tx.loyaltyEntry.deleteMany({
        where: { accountId: current.accountId },
      });
      await tx.payment.deleteMany({ where: { orderId: { in: ids } } });
      await tx.paymentOperation.updateMany({
        where: { orderId: { in: ids } },
        data: { replacesOperationId: null },
      });
      await tx.paymentOperation.deleteMany({ where: { orderId: { in: ids } } });
      await tx.inventoryMovement.deleteMany({
        where: { orderId: { in: ids } },
      });
      await tx.staffEarning.deleteMany({ where: { orderId: { in: ids } } });
      await tx.loyaltyPurchase.deleteMany({
        where: { brandId: current.brandId },
      });
      await tx.orderReturn.deleteMany({ where: { orderId: { in: ids } } });
      await tx.orderOperation.deleteMany({
        where: { locationId: current.locationId },
      });
      await tx.order.deleteMany({ where: { id: { in: ids } } });
      await tx.domainEvent.deleteMany({
        where: {
          OR: [
            { brandId: current.brandId },
            { locationId: current.locationId },
            { subjectId: { in: ids } },
          ],
        },
      });
      await tx.auditLog.deleteMany({
        where: {
          OR: [{ brandId: current.brandId }, { entityId: { in: ids } }],
        },
      });
      await tx.loyaltyAccount.deleteMany({
        where: { brandId: current.brandId },
      });
      await tx.loyaltyBonusProgram.deleteMany({
        where: { brandId: current.brandId },
      });
      await tx.staffCompensationPlan.deleteMany({
        where: { staffId: current.staffId },
      });
      await tx.staff.deleteMany({ where: { locationId: current.locationId } });
      await tx.product.deleteMany({ where: { brandId: current.brandId } });
      await tx.client.deleteMany({ where: { brandId: current.brandId } });
      await tx.location.delete({ where: { id: current.locationId } });
      await tx.brand.delete({ where: { id: current.brandId } });
    });
  }

  /** A confirmed sale of two units (20.00) to the client, without a payment. */
  async function sale(
    current: Fixture,
    sellerStaffId?: string,
  ): Promise<string> {
    const order = await creation.create(
      current.locationId,
      {
        clientId: current.clientId,
        items: [{ productId: current.productId, quantity: '2', sellerStaffId }],
      },
      actor,
    );
    await transitions.confirmItems(
      current.locationId,
      order.id,
      {
        itemIds: [order.items[0].id],
        expectedTotal: order.totalAmount.toFixed(2),
        idempotencyKey: `e2e-confirm-${randomUUID()}`,
      },
      actor,
    );
    return order.id;
  }

  const setBalance = (current: Fixture, balance: number) =>
    db.loyaltyAccount.update({
      where: { id: current.accountId },
      data: { balance },
    });
  const balanceOf = async (current: Fixture) =>
    (
      await db.loyaltyAccount.findUniqueOrThrow({
        where: { id: current.accountId },
      })
    ).balance.toFixed(2);
  const pay = (
    current: Fixture,
    orderId: string,
    bonus: number,
    method: PaymentInputMethod | null = PaymentInputMethod.CASH,
  ) =>
    orderPayments.recordPayment(
      current.locationId,
      orderId,
      { idempotencyKey: `e2e-pay-${randomUUID()}`, bonus, method },
      actor,
    );
  const kinds = async (current: Fixture) =>
    (
      await db.loyaltyEntry.findMany({
        where: { accountId: current.accountId },
        orderBy: { createdAt: 'asc' },
        select: { kind: true, amount: true },
      })
    ).map((entry) => [entry.kind, entry.amount.toFixed(2)]);

  it('the limit follows the program scope, then a payment redeems, a replacement and a void give bonuses back', async (context) => {
    if (!fixture) return context.skip();
    const current = fixture;
    await setBalance(current, 30);
    const orderId = await sale(current);

    // 50% of 20.00 of products: at most 10 bonuses.
    await expect(pay(current, orderId, 11)).rejects.toMatchObject({
      errorCode: 'BONUS_LIMIT_EXCEEDED',
      payload: { maxAmount: 10 },
    });
    // Products are not paid with bonuses when the program spends them on services only.
    await db.loyaltyBonusProgram.update({
      where: { brandId: current.brandId },
      data: { bonusSpendScope: BonusSpendScope.SERVICES },
    });
    await expect(pay(current, orderId, 1)).rejects.toMatchObject({
      errorCode: 'BONUS_LIMIT_EXCEEDED',
      payload: { maxAmount: 0 },
    });
    await db.loyaltyBonusProgram.update({
      where: { brandId: current.brandId },
      data: { bonusSpendScope: BonusSpendScope.SERVICES_AND_PRODUCTS },
    });
    expect(await balanceOf(current)).toBe('30.00');

    const first = await pay(current, orderId, 10);
    const records = await db.payment.findMany({
      where: { operationId: first },
      select: { method: true, amount: true, accountId: true },
    });
    expect(
      records.map((row) => [row.method, row.amount.toFixed(2)]).sort(),
    ).toEqual([
      [PaymentMethod.BONUS, '10.00'],
      [PaymentMethod.CASH, '10.00'],
    ]);
    expect(
      records.find((row) => row.method === PaymentMethod.BONUS)?.accountId,
    ).toBe(current.accountId);
    expect(await balanceOf(current)).toBe('20.00');

    // A replacement voids the first payment first: its 10 bonuses come back, 4 go out.
    const second = await pay(current, orderId, 4);
    expect(await balanceOf(current)).toBe('26.00');

    // Voiding the payment gives the 4 bonuses back.
    await orderPayments.voidPaymentOperation(
      current.locationId,
      orderId,
      second,
      { reason: 'Ошибка' },
      actor,
    );
    expect(await balanceOf(current)).toBe('30.00');
    expect(await kinds(current)).toEqual([
      [LoyaltyEntryKind.REDEEM, '-10.00'],
      [LoyaltyEntryKind.REDEEM_REVERSAL, '10.00'],
      [LoyaltyEntryKind.REDEEM, '-4.00'],
      [LoyaltyEntryKind.REDEEM_REVERSAL, '4.00'],
    ]);
  }, 60_000);

  it('a refund gives bonuses back before the money', async (context) => {
    if (!fixture) return context.skip();
    const current = fixture;
    await setBalance(current, 10);
    const orderId = await sale(current);
    await pay(current, orderId, 10);
    expect(await balanceOf(current)).toBe('0.00');

    const refund = await orderPayments.refund(
      current.locationId,
      orderId,
      {
        idempotencyKey: `e2e-refund-${randomUUID()}`,
        amount: '15.00',
        reason: 'Не подошёл',
      },
      actor,
    );
    const parts = await db.payment.findMany({
      where: { operationId: refund },
      select: { method: true, amount: true },
    });
    expect(
      parts.map((row) => [row.method, row.amount.toFixed(2)]).sort(),
    ).toEqual([
      [PaymentMethod.BONUS, '10.00'],
      [PaymentMethod.CASH, '5.00'],
    ]);
    expect(await balanceOf(current)).toBe('10.00');
    const last = await db.loyaltyEntry.findFirstOrThrow({
      where: { accountId: current.accountId },
      orderBy: { createdAt: 'desc' },
    });
    expect([last.kind, last.amount.toFixed(2)]).toEqual([
      LoyaltyEntryKind.REFUND,
      '10.00',
    ]);
  }, 60_000);

  it('two payments racing for one balance: one redeems, the other sees what is left', async (context) => {
    if (!fixture) return context.skip();
    const current = fixture;
    await setBalance(current, 15);
    const [a, b] = [await sale(current), await sale(current)];

    const results = await Promise.allSettled([
      pay(current, a, 10),
      pay(current, b, 10),
    ]);
    const failed = results.filter((row) => row.status === 'rejected');
    expect(results.filter((row) => row.status === 'fulfilled')).toHaveLength(1);
    expect(failed).toHaveLength(1);
    expect((failed[0] as PromiseRejectedResult).reason).toMatchObject({
      errorCode: 'BONUS_BALANCE_EXCEEDED',
      payload: { balance: 5 },
    });
    expect(await balanceOf(current)).toBe('5.00');
  }, 60_000);

  it('with payment tracking off a bonus payment still goes through and writes only bonuses', async (context) => {
    if (!fixture) return context.skip();
    const current = fixture;
    await setBalance(current, 10);
    const orderId = await sale(current);
    await db.location.update({
      where: { id: current.locationId },
      data: { paymentTrackingMode: PaymentTrackingMode.DISABLED },
    });
    try {
      await expect(pay(current, orderId, 5)).rejects.toMatchObject({
        errorCode: 'PAYMENT_SPLIT_INVALID',
      });
      const operationId = await pay(current, orderId, 5, null);
      const parts = await db.payment.findMany({
        where: { operationId, type: PaymentType.PAYMENT },
        select: { method: true, amount: true },
      });
      expect(parts.map((row) => [row.method, row.amount.toFixed(2)])).toEqual([
        [PaymentMethod.BONUS, '5.00'],
      ]);
      expect(await balanceOf(current)).toBe('5.00');
    } finally {
      await db.location.update({
        where: { id: current.locationId },
        data: { paymentTrackingMode: PaymentTrackingMode.MANUAL },
      });
    }
  }, 60_000);

  it('the master percent skips the part paid with bonuses when the pay scheme says so', async (context) => {
    if (!fixture) return context.skip();
    const current = fixture;
    await setBalance(current, 10);
    await db.staffCompensationPlan.create({
      data: {
        locationId: current.locationId,
        staffId: current.staffId,
        effectiveFrom: new Date('2026-01-01'),
        productCommissionPercent: 10,
        excludeBonusPaidPart: true,
      },
    });
    const orderId = await sale(current, current.staffId);
    const operationId = await pay(current, orderId, 10);
    const sync = () =>
      payroll.syncPayment(orderId, {
        id: randomUUID(),
        type: 'payment.recorded',
        version: 1,
        occurredAt: new Date().toISOString(),
        brandId: current.brandId,
        locationId: current.locationId,
        actor,
        subject: null,
        data: { orderId, operationId },
      } as never);
    const earned = async () => {
      const earnings = await db.staffEarning.findMany({
        where: { orderId, staffId: current.staffId },
        select: { amount: true, bonusPaidAmount: true },
      });
      return {
        total: earnings
          .reduce((sum, row) => sum + Number(row.amount), 0)
          .toFixed(2),
        bonusPaid: earnings.some(
          (row) => row.bonusPaidAmount?.toFixed(2) === '10.00',
        ),
      };
    };
    await sync();

    // 10% of 20.00 is 2.00; the 10.00 paid with bonuses takes 1.00 off.
    expect(await earned()).toEqual({ total: '1.00', bonusPaid: true });
    // The payment keeps the scope it was made with.
    const bonusRecord = await db.payment.findFirstOrThrow({
      where: { operationId, method: PaymentMethod.BONUS },
    });
    expect(bonusRecord.bonusSpendScope).toBe(
      BonusSpendScope.SERVICES_AND_PRODUCTS,
    );

    // Bonuses on services only from now on: the share of this sale does not move.
    await db.loyaltyBonusProgram.update({
      where: { brandId: current.brandId },
      data: { bonusSpendScope: BonusSpendScope.SERVICES },
    });
    try {
      await sync();
      expect(await earned()).toEqual({ total: '1.00', bonusPaid: true });
    } finally {
      await db.loyaltyBonusProgram.update({
        where: { brandId: current.brandId },
        data: { bonusSpendScope: BonusSpendScope.SERVICES_AND_PRODUCTS },
      });
    }
  }, 60_000);

  it('the return window shows the bonuses the return takes back', async (context) => {
    if (!fixture) return context.skip();
    const current = fixture;
    await setBalance(current, 1);
    const orderId = await sale(current);
    const order = await db.order.findUniqueOrThrow({
      where: { id: orderId },
      include: { items: true },
    });
    // The purchase of the sale as the sync leaves it: 20.00 of products at 10%, 2 bonuses.
    await db.loyaltyPurchase.create({
      data: {
        brandId: current.brandId,
        clientId: current.clientId,
        source: 'ORDER',
        orderId,
        locationId: current.locationId,
        occurredAt: order.occurredAt,
        active: true,
        servicesAmount: 0,
        prepaidAmount: 0,
        productsAmount: 20,
        nonMoneyAmount: 0,
        spendAmount: 20,
        rewardType: 'BONUS',
        servicesPercent: 10,
        productsPercent: 10,
        earnsOnPrepaid: true,
        bonusTarget: 2,
      },
    });
    const preview = (quantity: string) =>
      returns.preview(current.locationId, orderId, [
        { orderItemId: order.items[0].id, quantity },
      ]);

    // One of two units: 1 bonus of 2 is removed.
    expect((await preview('1')).bonus).toEqual({ remove: 1, removable: 1 });
    // Both: 2 bonuses, 1 is left on the balance.
    expect((await preview('2')).bonus).toEqual({ remove: 2, removable: 1 });
  }, 60_000);

  describe('the bonus hint of the online booking', () => {
    const phone = '+375290000077';
    const price = (current: Fixture, phoneToken?: string) =>
      selection.price(
        current.locationId,
        {
          clientPhone: phone,
          products: [{ productId: current.productId, quantity: '2' }],
        },
        { cabinet: false, phoneToken },
      );
    const otherPhone = '+375290000099';
    const tokenOf = (number: string, brandId: string) =>
      phoneTokens.issue({ phone: number, brandId, origin: undefined });
    beforeAll(async () => {
      // A token counts only for a confirmed phone.
      for (const number of [phone, otherPhone])
        await db.verifiedPhone.upsert({
          where: { phone: number },
          create: {
            phone: number,
            verifiedAt: new Date(),
            lastUsedAt: new Date(),
          },
          update: {},
        });
    });
    afterAll(async () => {
      await db.verifiedPhone.deleteMany({
        where: { phone: { in: [phone, otherPhone] } },
      });
    });
    const program = (
      current: Fixture,
      data: { enabled?: boolean; bonusSpendScope?: BonusSpendScope },
    ) =>
      db.loyaltyBonusProgram.update({
        where: { brandId: current.brandId },
        data,
      });

    it('shows the most bonuses may pay only with a token of the phone', async (context) => {
      if (!fixture) return context.skip();
      const current = fixture;
      await setBalance(current, 30);
      const token = tokenOf(phone, current.brandId);

      // 50% of 20.00 of products.
      expect((await price(current, token)).bonusMaxAmount).toBe(10);
      expect((await price(current)).bonusMaxAmount).toBeNull();
      expect(
        (await price(current, tokenOf(otherPhone, current.brandId)))
          .bonusMaxAmount,
      ).toBeNull();
      // Confirmed in the widget of another brand.
      expect(
        (await price(current, tokenOf(phone, 'another-brand'))).bonusMaxAmount,
      ).toBeNull();
      // Less on the balance than the limit.
      await setBalance(current, 4);
      expect((await price(current, token)).bonusMaxAmount).toBe(4);
      // Nothing on the balance.
      await setBalance(current, 0);
      expect((await price(current, token)).bonusMaxAmount).toBeNull();
    }, 60_000);

    it('follows the program: off - no hint, services only - products give 0', async (context) => {
      if (!fixture) return context.skip();
      const current = fixture;
      await setBalance(current, 30);
      const token = tokenOf(phone, current.brandId);
      try {
        await program(current, { enabled: false });
        expect((await price(current, token)).bonusMaxAmount).toBeNull();
        await program(current, {
          enabled: true,
          bonusSpendScope: BonusSpendScope.SERVICES,
        });
        expect((await price(current, token)).bonusMaxAmount).toBe(0);
      } finally {
        await program(current, {
          enabled: true,
          bonusSpendScope: BonusSpendScope.SERVICES_AND_PRODUCTS,
        });
      }
    }, 60_000);
  });
});
