import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import { PaymentType, PrismaClient, ProductUnit } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { OrderPaymentsFacade } from '../src/modules/orders/order-payments.facade.js';
import { OrderCreationService } from '../src/modules/orders/services/order-creation.service.js';
import { OrderProductTransitionService } from '../src/modules/orders/services/order-product-transition.service.js';
import { OrderReturnService } from '../src/modules/orders/services/order-return.service.js';
import { NESTED_PAYMENT_KEY_PREFIX } from '../src/modules/payments/constants/payment.constants.js';
import { PaymentInputMethod } from '../src/modules/payments/enums/payment-input-method.enum.js';
import { PrismaErrorCode } from '../src/shared/database/errors/prisma-error-codes.js';

/**
 * Keyed order operations against the real database (docs/refactoring-plan.md, D8, Ф1b, B5):
 * parallel repeats of one key give one effect and the same response, payment and refund
 * included, and a foreign unique conflict inside an operation comes out as itself, not as a
 * 409 of idempotency. The repeats must commit side by side, so this spec writes real rows: its
 * own brand and location with an untracked product, removed in afterAll with everything sold.
 * Never borrow an existing brand: its staff are real people. The app runs as API only, so no
 * relay picks up its events.
 */
const url = process.env.TEST_DATABASE_URL;
const actor = { name: 'e2e идемпотентность', role: AuditActorRole.OWNER };
const MARK = `e2e-idempotency-${randomUUID().slice(0, 8)}`;
const REPEATS = 4;

interface Fixture {
  brandId: string;
  locationId: string;
  productId: string;
}

describe.skipIf(!url)('Order idempotency on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let creation: OrderCreationService;
  let orderPayments: OrderPaymentsFacade;
  // The services themselves: their results carry the payment and the refund.
  let transitions: OrderProductTransitionService;
  let returns: OrderReturnService;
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
    orderPayments = app.get(OrderPaymentsFacade);
    transitions = app.get(OrderProductTransitionService);
    returns = app.get(OrderReturnService);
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
    fixture = {
      brandId: brand.id,
      locationId: location.id,
      productId: product.id,
    };
  }, 120_000);

  afterAll(async () => {
    await removeOrders();
    await removeBrand();
    await app?.close();
    await db.$disconnect();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  /** Everything the test orders left: journal, stock, events, history, then the orders. */
  async function removeOrders(): Promise<void> {
    // By the author: a run that stopped halfway leaves nothing behind for the next one.
    const ids = (
      await db.order.findMany({
        where: { createdByName: actor.name },
        select: { id: true },
      })
    ).map((row) => row.id);
    if (!ids.length) return;
    await db.$transaction(async (tx) => {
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
      await tx.domainEvent.deleteMany({ where: { subjectId: { in: ids } } });
      await tx.auditLog.deleteMany({ where: { entityId: { in: ids } } });
      await tx.orderReturn.deleteMany({ where: { orderId: { in: ids } } });
      await tx.order.deleteMany({ where: { id: { in: ids } } });
    });
  }

  /** The brand of the spec with its events: some have no subject. */
  async function removeBrand(): Promise<void> {
    const current = fixture;
    if (!current) return;
    await db.$transaction(async (tx) => {
      await tx.domainEvent.deleteMany({
        where: {
          OR: [{ brandId: current.brandId }, { locationId: current.locationId }],
        },
      });
      await tx.auditLog.deleteMany({ where: { brandId: current.brandId } });
      await tx.product.deleteMany({ where: { brandId: current.brandId } });
      await tx.location.delete({ where: { id: current.locationId } });
      await tx.brand.delete({ where: { id: current.brandId } });
    });
  }

  /** A draft sale of two units; its total is what a confirmation expects. */
  async function draftSale(
    current: Fixture,
  ): Promise<{ id: string; itemId: string; total: string }> {
    const order = await creation.create(
      current.locationId,
      { items: [{ productId: current.productId, quantity: '2' }] },
      actor,
    );
    return {
      id: order.id,
      itemId: order.items[0].id,
      total: order.totalAmount.toFixed(2),
    };
  }

  function repeat<T>(call: () => Promise<T>): Promise<T[]> {
    return Promise.all(Array.from({ length: REPEATS }, call));
  }

  it('parallel repeats of a confirmation, a return and a payment give one effect and one response', async (context) => {
    if (!fixture) return context.skip();
    const { locationId } = fixture;
    const sale = await draftSale(fixture);

    // Confirmation with its payment.
    const confirmKey = `e2e-confirm-${randomUUID()}`;
    const confirmed = await repeat(() =>
      transitions.confirmItems(
        locationId,
        sale.id,
        {
          itemIds: [sale.itemId],
          expectedTotal: sale.total,
          idempotencyKey: confirmKey,
          payment: { method: PaymentInputMethod.CASH },
        },
        actor,
      ),
    );
    const paymentIds = new Set(confirmed.map((row) => row.paymentOperationId));
    expect(paymentIds.size).toBe(1);
    expect([...paymentIds][0]).toEqual(expect.any(String));
    expect(new Set(confirmed.map((row) => row.order.id))).toEqual(
      new Set([sale.id]),
    );
    expect(confirmed.filter((row) => row.changed)).toHaveLength(1);
    expect(
      await db.paymentOperation.count({
        where: {
          locationId,
          idempotencyKey: NESTED_PAYMENT_KEY_PREFIX.CONFIRM + confirmKey,
        },
      }),
    ).toBe(1);
    expect(
      await db.orderOperation.count({
        where: { locationId, idempotencyKey: confirmKey },
      }),
    ).toBe(1);

    // Return of one unit: the money of it goes back.
    const returnKey = `e2e-return-${randomUUID()}`;
    const returned = await repeat(() =>
      returns.create(
        locationId,
        sale.id,
        {
          idempotencyKey: returnKey,
          reason: 'Проверка повтора',
          items: [{ orderItemId: sale.itemId, quantity: '1' }],
        },
        actor,
      ),
    );
    const refundIds = new Set(returned.map((row) => row.refundOperationId));
    expect(refundIds.size).toBe(1);
    expect([...refundIds][0]).toEqual(expect.any(String));
    expect(await db.orderReturn.count({ where: { orderId: sale.id } })).toBe(1);
    expect(
      await db.paymentOperation.count({
        where: { orderId: sale.id, type: PaymentType.REFUND },
      }),
    ).toBe(1);

    // A new payment that replaces the first one.
    const paymentKey = `e2e-payment-${randomUUID()}`;
    const paid = await repeat(() =>
      orderPayments.recordPayment(
        locationId,
        sale.id,
        { idempotencyKey: paymentKey, method: PaymentInputMethod.CARD },
        actor,
      ),
    );
    expect(new Set(paid).size).toBe(1);
    expect(
      await db.paymentOperation.count({
        where: { locationId, idempotencyKey: paymentKey },
      }),
    ).toBe(1);

    // A refund through its own endpoint.
    const refundKey = `e2e-refund-${randomUUID()}`;
    const refunded = await repeat(() =>
      orderPayments.refund(
        locationId,
        sale.id,
        {
          idempotencyKey: refundKey,
          amount: '1.00',
          reason: 'Проверка повтора',
        },
        actor,
      ),
    );
    expect(new Set(refunded).size).toBe(1);
    expect(
      await db.paymentOperation.count({
        where: { locationId, idempotencyKey: refundKey },
      }),
    ).toBe(1);

    // A payment and a refund keep one record each: the journal operation, no order operation.
    expect(
      await db.orderOperation.count({
        where: { locationId, idempotencyKey: { in: [paymentKey, refundKey] } },
      }),
    ).toBe(0);

    // The same payment or refund key with another request.
    await expect(
      orderPayments.recordPayment(
        locationId,
        sale.id,
        { idempotencyKey: paymentKey, method: PaymentInputMethod.CASH },
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'PAYMENT_IDEMPOTENCY_CONFLICT',
      payload: { operationId: paid[0] },
    });
    await expect(
      orderPayments.refund(
        locationId,
        sale.id,
        { idempotencyKey: refundKey, amount: '2.00', reason: 'Другой' },
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'PAYMENT_IDEMPOTENCY_CONFLICT',
      payload: { operationId: refunded[0] },
    });
    // A refund with the key of the payment is another request too.
    await expect(
      orderPayments.refund(
        locationId,
        sale.id,
        {
          idempotencyKey: paymentKey,
          amount: '1.00',
          reason: 'Проверка повтора',
        },
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'PAYMENT_IDEMPOTENCY_CONFLICT',
      payload: { operationId: paid[0] },
    });

    // The same key with another request.
    await expect(
      returns.create(
        locationId,
        sale.id,
        {
          idempotencyKey: returnKey,
          reason: 'Другой запрос',
          items: [{ orderItemId: sale.itemId, quantity: '1' }],
        },
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'ORDER_IDEMPOTENCY_CONFLICT',
      payload: { orderId: sale.id },
    });
  }, 60_000);

  it('a foreign unique conflict inside an operation keeps its own error', async (context) => {
    if (!fixture) return context.skip();
    const { locationId } = fixture;
    const sale = await draftSale(fixture);

    // The nested payment key of the confirmation is taken by an unrelated journal row.
    const confirmKey = `e2e-confirm-${randomUUID()}`;
    await db.paymentOperation.create({
      data: {
        locationId,
        orderId: sale.id,
        type: PaymentType.PAYMENT,
        idempotencyKey: NESTED_PAYMENT_KEY_PREFIX.CONFIRM + confirmKey,
        requestHash: '0'.repeat(64),
        createdByName: actor.name,
      },
    });
    await expect(
      transitions.confirmItems(
        locationId,
        sale.id,
        {
          itemIds: [sale.itemId],
          expectedTotal: sale.total,
          idempotencyKey: confirmKey,
          payment: { method: PaymentInputMethod.CASH },
        },
        actor,
      ),
    ).rejects.toMatchObject({
      code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
    });
    expect(
      await db.orderOperation.count({
        where: { locationId, idempotencyKey: confirmKey },
      }),
    ).toBe(0);
    await db.paymentOperation.deleteMany({ where: { orderId: sale.id } });

    // Confirmed without a payment, then a return whose key an older return row holds.
    await transitions.confirmItems(
      locationId,
      sale.id,
      {
        itemIds: [sale.itemId],
        expectedTotal: sale.total,
        idempotencyKey: `e2e-confirm-${randomUUID()}`,
      },
      actor,
    );
    const returnKey = `e2e-return-${randomUUID()}`;
    await db.orderReturn.create({
      data: {
        locationId,
        orderId: sale.id,
        reason: 'Старый возврат',
        occurredAt: new Date(),
        idempotencyKey: returnKey,
        requestHash: '0'.repeat(64),
        createdByName: actor.name,
      },
    });
    await expect(
      returns.create(
        locationId,
        sale.id,
        {
          idempotencyKey: returnKey,
          reason: 'Проверка',
          items: [{ orderItemId: sale.itemId, quantity: '1' }],
        },
        actor,
      ),
    ).rejects.toMatchObject({
      code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
    });
    expect(
      await db.orderOperation.count({
        where: { locationId, idempotencyKey: returnKey },
      }),
    ).toBe(0);
  }, 60_000);
});
