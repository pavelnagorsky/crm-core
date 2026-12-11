import { INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaPg } from '@prisma/adapter-pg';
import {
  BusinessRole,
  CertificateAmountType,
  InventoryDocumentType,
  InventoryMovementType,
  OrderItemStatus,
  OrderItemType,
  OrderStatus,
  PaymentMethod,
  PaymentTrackingMode,
  PaymentType,
  PrismaClient,
  ProductUnit,
} from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { Claim } from '../src/modules/access/enums/claim.enum.js';
import { AuditActorRole } from '../src/modules/audit/enums/audit-actor-role.enum.js';
import { AuditEvent } from '../src/modules/audit/enums/audit-event.enum.js';
import { tokenPayload } from '../src/modules/auth/testing/factories/token-payload.factory.js';
import { TokenPayloadDto } from '../src/modules/auth/dto/token-payload.dto.js';
import { InventoryDocumentTargetStatus } from '../src/modules/inventory/enums/inventory-document-target-status.enum.js';
import { InventoryFacade } from '../src/modules/inventory/inventory.facade.js';
import { ValidityUnit } from '../src/modules/loyalty/enums/validity-unit.enum.js';
import { OrdersAggregatesService } from '../src/modules/orders/aggregates/services/orders-aggregates.service.js';
import { OrdersController } from '../src/modules/orders/controllers/orders.controller.js';
import { OrderItemsReturned } from '../src/modules/orders/events/order.events.js';
import { OrderCreationService } from '../src/modules/orders/services/order-creation.service.js';
import { OrderPricingPreviewService } from '../src/modules/orders/services/order-pricing-preview.service.js';
import { OrderProductTransitionService } from '../src/modules/orders/services/order-product-transition.service.js';
import { OrderReturnService } from '../src/modules/orders/services/order-return.service.js';

/**
 * Sales against the real database (docs/refactoring-plan.md, Ф7, В3): a certificate sale, a
 * return, a void, «Оприходовать и продать» for a user who may correct stock and its refusal
 * for one who may not, and a receipt that cannot be cancelled below 0. The spec makes its own
 * brand and location with a tracked product and a certificate template, and removes all of it in
 * afterAll, events without a subject included. Never borrow an existing brand: its staff are real
 * people and get the low-stock emails. The app runs as API only, so no relay picks up its events.
 */
const url = process.env.TEST_DATABASE_URL;
const FIRST = 'e2e';
const LAST = 'продажи';
const actor = { name: `${FIRST} ${LAST}`, role: AuditActorRole.OWNER };
const MARK = `e2e-sales-${randomUUID().slice(0, 8)}`;

interface Fixture {
  locationId: string;
  brandId: string;
  productId: string;
  productLocationId: string;
  templateId: string;
}

describe.skipIf(!url)('Sales, returns and stock on PostgreSQL', () => {
  const db = new PrismaClient({
    adapter: new PrismaPg({ connectionString: url }),
  });
  let app: INestApplication;
  let controller: OrdersController;
  let creation: OrderCreationService;
  let transitions: OrderProductTransitionService;
  let returns: OrderReturnService;
  let pricing: OrderPricingPreviewService;
  let inventory: InventoryFacade;
  let aggregates: OrdersAggregatesService;
  let fixture: Fixture | null = null;
  const appRole = process.env.APP_ROLE;

  beforeAll(async () => {
    process.env.APP_ROLE = 'api';
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    const brand = await db.brand.create({ data: { name: MARK } });
    const own = await db.location.create({
      data: {
        brandId: brand.id,
        name: MARK,
        countryCode: 'BY',
        currency: 'BYN',
        timezone: 'Europe/Minsk',
      },
    });
    const location = { locationId: own.id, brandId: brand.id };
    {
      const product = await db.product.create({
        data: {
          brandId: location.brandId,
          name: `${MARK} шампунь`,
          unit: ProductUnit.PIECE,
          locations: {
            create: {
              locationId: location.locationId,
              retailPrice: '10.00',
              trackInventory: true,
            },
          },
        },
        include: { locations: true },
      });
      const template = await db.certificateTemplate.create({
        data: {
          brandId: location.brandId,
          name: `${MARK} сертификат`,
          amountType: CertificateAmountType.FIXED,
          amount: '50.00',
          validityValue: 3,
          validityUnit: ValidityUnit.MONTH,
          forServices: true,
          forProducts: true,
          terms: 'e2e',
        },
      });
      fixture = {
        ...location,
        productId: product.id,
        productLocationId: product.locations[0].id,
        templateId: template.id,
      };
    }
    const { AppModule } = await import('../src/app.module.js');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    controller = app.get(OrdersController);
    creation = app.get(OrderCreationService);
    transitions = app.get(OrderProductTransitionService);
    returns = app.get(OrderReturnService);
    pricing = app.get(OrderPricingPreviewService);
    inventory = app.get(InventoryFacade);
    aggregates = app.get(OrdersAggregatesService, { strict: false });
  }, 120_000);

  afterAll(async () => {
    await cleanup();
    await app?.close();
    await db.$disconnect();
    if (appRole === undefined) delete process.env.APP_ROLE;
    else process.env.APP_ROLE = appRole;
  });

  /** Everything the spec wrote, children first. */
  async function cleanup(): Promise<void> {
    if (!fixture) return;
    const current = fixture;
    const orderIds = (
      await db.order.findMany({
        where: { createdByName: actor.name, locationId: current.locationId },
        select: { id: true },
      })
    ).map((row) => row.id);
    const documentIds = (
      await db.inventoryDocument.findMany({
        where: { createdByName: actor.name, locationId: current.locationId },
        select: { id: true },
      })
    ).map((row) => row.id);
    const accountIds = (
      await db.loyaltyAccount.findMany({
        where: { orderId: { in: orderIds } },
        select: { id: true },
      })
    ).map((row) => row.id);
    const subjects = [...orderIds, ...documentIds, ...accountIds];
    await db.$transaction(async (tx) => {
      await tx.inventoryMovement.updateMany({
        where: { productLocationId: current.productLocationId },
        data: { reversedMovementId: null },
      });
      await tx.inventoryMovement.deleteMany({
        where: { productLocationId: current.productLocationId },
      });
      await tx.inventoryDocument.deleteMany({
        where: { id: { in: documentIds } },
      });
      await tx.inventoryBalance.deleteMany({
        where: { productLocationId: current.productLocationId },
      });
      await tx.loyaltyAccount.deleteMany({ where: { id: { in: accountIds } } });
      await tx.payment.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.paymentOperation.deleteMany({
        where: { orderId: { in: orderIds } },
      });
      await tx.staffEarning.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.orderReturn.deleteMany({ where: { orderId: { in: orderIds } } });
      await tx.orderOperation.deleteMany({
        where: { orderId: { in: orderIds } },
      });
      await tx.order.deleteMany({ where: { id: { in: orderIds } } });
      // By brand and location too: `StockFell` has no subject.
      await tx.domainEvent.deleteMany({
        where: {
          OR: [
            { subjectId: { in: subjects } },
            { brandId: current.brandId },
            { locationId: current.locationId },
          ],
        },
      });
      await tx.auditLog.deleteMany({
        where: {
          OR: [{ entityId: { in: subjects } }, { brandId: current.brandId }],
        },
      });
      await tx.certificateTemplate.delete({ where: { id: current.templateId } });
      await tx.product.delete({ where: { id: current.productId } });
      await tx.location.delete({ where: { id: current.locationId } });
      await tx.brand.delete({ where: { id: current.brandId } });
    });
  }

  function token(canAdjustStock: boolean): TokenPayloadDto {
    const current = fixture!;
    const base = tokenPayload(
      BusinessRole.MANAGER,
      current.locationId,
      current.brandId,
    );
    const permissions = structuredClone(base.permissions ?? {});
    if (!canAdjustStock)
      for (const grants of Object.values(permissions))
        if (!Array.isArray(grants)) delete grants[Claim.INVENTORY];
    return {
      ...base,
      sub: randomUUID(),
      firstName: FIRST,
      lastName: LAST,
      permissions,
    };
  }

  async function stock(): Promise<string> {
    const balance = await db.inventoryBalance.findUnique({
      where: { productLocationId: fixture!.productLocationId },
    });
    return balance?.quantityOnHand.toString() ?? '0';
  }

  /** Stock received by a posted receipt at 4.00 a piece. */
  async function receive(quantity: string) {
    const current = fixture!;
    const draft = await inventory.createDocument(
      current.locationId,
      {
        type: InventoryDocumentType.RECEIPT,
        occurredAt: new Date(Date.now() - 60_000).toISOString(),
        items: [{ productId: current.productId, quantity, unitCost: '4.00' }],
      } as never,
      actor,
    );
    return inventory.changeDocumentStatus(
      draft,
      InventoryDocumentTargetStatus.POSTED,
      actor,
    );
  }

  /** What the sale form would expect for these products and certificates. */
  async function expectedTotal(
    quantity: string,
    certificates: { templateId: string }[] = [],
  ): Promise<string> {
    const current = fixture!;
    const preview = await pricing.preview(
      current.locationId,
      {
        items: quantity
          ? [{ productId: current.productId, quantity }]
          : [],
        certificates,
      } as never,
      false,
      { canReadPurchaseCost: false },
    );
    return preview.totalAmount.toFixed(2);
  }

  async function sale(quantity: string, certificates: { templateId: string }[] = []) {
    const current = fixture!;
    return creation.create(
      current.locationId,
      {
        confirmImmediately: true,
        idempotencyKey: `${MARK}-${randomUUID()}`,
        expectedTotal: await expectedTotal(quantity, certificates),
        items: quantity
          ? [{ productId: current.productId, quantity }]
          : [],
        certificates,
      },
      actor,
    );
  }

  it('sells a certificate: a confirmed line and an active certificate of the sale', async (context) => {
    if (!fixture) return context.skip();
    const order = await sale('', [{ templateId: fixture.templateId }]);
    const [line] = order.items;
    expect(line).toMatchObject({
      type: OrderItemType.CERTIFICATE,
      status: OrderItemStatus.CONFIRMED,
      catalogItemId: fixture.templateId,
    });
    expect(line.lineTotal.toFixed(2)).toBe('50.00');
    expect(order.totalAmount.toFixed(2)).toBe('50.00');
    const account = await db.loyaltyAccount.findFirst({
      where: { orderId: order.id, orderItemId: line.id },
    });
    expect(account?.status).toBe('ACTIVE');
    expect(
      (
        await db.domainEvent.findMany({
          where: { subjectId: order.id },
          select: { type: true },
        })
      )
        .map((row) => row.type)
        .sort(),
    ).toEqual(['order.created', 'order.items-confirmed']);
  });

  it('returns part of a sale: stock comes back and the return is one event with one history row', async (context) => {
    if (!fixture) return context.skip();
    await receive('5');
    const before = await stock();
    const order = await sale('3');
    expect(Number(await stock())).toBe(Number(before) - 3);
    const [line] = order.items;
    const { order: returned } = await returns.create(
      fixture.locationId,
      order.id,
      {
        idempotencyKey: `${MARK}-${randomUUID()}`,
        reason: 'Не подошёл',
        items: [{ orderItemId: line.id, quantity: '1' }],
      },
      actor,
    );
    expect(Number(await stock())).toBe(Number(before) - 2);
    expect(returned.totalAmount.toFixed(2)).toBe(
      line.lineTotal.mul(2).div(3).toFixed(2),
    );
    const reversal = await db.inventoryMovement.findFirst({
      where: { orderId: order.id, type: InventoryMovementType.SALE_REVERSAL },
    });
    expect(reversal?.quantityDelta.toString()).toBe('1');
    expect(reversal?.orderReturnItemId).toEqual(expect.any(String));
    const events = await db.domainEvent.findMany({
      where: { subjectId: order.id, type: { in: ['order.updated', OrderItemsReturned.type] } },
    });
    expect(events.map((row) => row.type)).toEqual([OrderItemsReturned.type]);
    const history = await db.auditLog.findMany({
      where: {
        entityId: order.id,
        eventType: { in: [AuditEvent.ORDER_UPDATED, AuditEvent.ORDER_ITEM_REVERSED] },
      },
    });
    expect(history.map((row) => row.eventType)).toEqual([
      AuditEvent.ORDER_ITEM_REVERSED,
    ]);
  });

  it('voids a sale: every line reversed, stock and certificate back', async (context) => {
    if (!fixture) return context.skip();
    await receive('2');
    const before = await stock();
    const order = await sale('2', [{ templateId: fixture.templateId }]);
    expect(Number(await stock())).toBe(Number(before) - 2);
    const { order: voided } = await transitions.void(
      fixture.locationId,
      order.id,
      'Ошибка кассира',
      actor,
    );
    expect(voided.status).toBe(OrderStatus.VOIDED);
    expect(voided.items.every((item) => item.status === OrderItemStatus.REVERSED)).toBe(true);
    expect(await stock()).toBe(before);
    const account = await db.loyaltyAccount.findFirst({
      where: { orderId: order.id },
    });
    expect(account?.status).toBe('VOIDED');
    expect(
      await db.domainEvent.count({
        where: { subjectId: order.id, type: 'order.voided' },
      }),
    ).toBe(1);
  });

  it('receives the missing stock and sells for a user who may correct stock', async (context) => {
    if (!fixture) return context.skip();
    const before = await stock();
    const quantity = String(Number(before) + 2);
    const total = await expectedTotal(quantity);
    const dto = {
      confirmImmediately: true,
      idempotencyKey: `${MARK}-${randomUUID()}`,
      expectedTotal: total,
      items: [{ productId: fixture.productId, quantity }],
    };
    // Without the flag: the shortfall with what is missing, nothing written.
    await expect(
      controller.create(fixture.locationId, dto, token(true)),
    ).rejects.toMatchObject({
      errorCode: 'INVENTORY_INSUFFICIENT_STOCK',
      payload: {
        lines: [
          {
            productId: fixture.productId,
            productName: `${MARK} шампунь`,
            unit: ProductUnit.PIECE,
            missingQuantity: '2',
          },
        ],
      },
    });
    // The same request, the same key, with the flag.
    const created = await controller.create(
      fixture.locationId,
      { ...dto, adjustMissingStock: true },
      token(true),
    );
    expect(await stock()).toBe('0');
    const adjustment = await db.inventoryDocument.findFirst({
      where: {
        locationId: fixture.locationId,
        type: InventoryDocumentType.ADJUSTMENT,
        reason: 'Найден при продаже',
        items: { some: { productId: fixture.productId } },
      },
      include: { items: true, movements: true },
      orderBy: { createdAt: 'desc' },
    });
    expect(adjustment?.status).toBe('POSTED');
    expect(adjustment?.items[0].quantity.toString()).toBe('2');
    expect(adjustment?.movements[0].quantityDelta.toString()).toBe('2');
    const order = await db.order.findUniqueOrThrow({
      where: { id: created.responseValue!.id },
      include: { items: true },
    });
    expect(order.items[0].status).toBe(OrderItemStatus.CONFIRMED);
  });

  it('refuses the adjustment to a user who may not correct stock', async (context) => {
    if (!fixture) return context.skip();
    const documentsBefore = await db.inventoryDocument.count({
      where: { locationId: fixture.locationId, reason: 'Найден при продаже' },
    });
    const total = await expectedTotal('1');
    await expect(
      controller.create(
        fixture.locationId,
        {
          confirmImmediately: true,
          idempotencyKey: `${MARK}-${randomUUID()}`,
          expectedTotal: total,
          items: [{ productId: fixture.productId, quantity: '1' }],
          adjustMissingStock: true,
        },
        token(false),
      ),
    ).rejects.toMatchObject({
      errorCode: 'INVENTORY_INSUFFICIENT_STOCK',
      payload: { lines: [expect.objectContaining({ missingQuantity: '1' })] },
    });
    expect(
      await db.inventoryDocument.count({
        where: { locationId: fixture.locationId, reason: 'Найден при продаже' },
      }),
    ).toBe(documentsBefore);
    expect(await stock()).toBe('0');
  });

  it('refuses to cancel a receipt whose goods are already sold', async (context) => {
    if (!fixture) return context.skip();
    const receipt = await receive('3');
    await sale('2');
    await expect(
      inventory.changeDocumentStatus(
        receipt,
        InventoryDocumentTargetStatus.VOIDED,
        actor,
      ),
    ).rejects.toMatchObject({
      errorCode: 'INVENTORY_VOID_STOCK_BELOW_ZERO',
      payload: {
        lines: [
          expect.objectContaining({
            productId: fixture.productId,
            missingQuantity: '2',
          }),
        ],
      },
    });
    expect(await stock()).toBe('1');
  });

  it('the database refuses a negative balance too', async (context) => {
    if (!fixture) return context.skip();
    await expect(
      db.inventoryBalance.update({
        where: { productLocationId: fixture.productLocationId },
        data: { quantityOnHand: '-1' },
      }),
    ).rejects.toThrow();
  });
  /** Payment tracking of the fixture location is on: the journal takes marks. */
  async function tracked(): Promise<boolean> {
    const location = await db.location.findUniqueOrThrow({
      where: { id: fixture!.locationId },
      select: { paymentTrackingMode: true },
    });
    return location.paymentTrackingMode === PaymentTrackingMode.MANUAL;
  }

  /** Product revenue of the fixture product today («Продано»: returns netted). */
  function revenue() {
    const now = Date.now();
    return aggregates.productRevenue({
      locationIds: [fixture!.locationId],
      from: new Date(now - 86_400_000),
      to: new Date(now + 86_400_000),
      catalogItemId: fixture!.productId,
    });
  }

  /** A card mark of the sale, as the payment form would record it. */
  async function markCard(orderId: string, amount: string): Promise<void> {
    const now = new Date();
    await db.paymentOperation.create({
      data: {
        locationId: fixture!.locationId,
        orderId,
        type: PaymentType.PAYMENT,
        idempotencyKey: `${MARK}-${randomUUID()}`,
        requestHash: 'd'.repeat(64),
        createdByName: actor.name,
        payments: {
          create: {
            locationId: fixture!.locationId,
            orderId,
            type: PaymentType.PAYMENT,
            method: PaymentMethod.CARD,
            amount,
            currency: 'BYN',
            occurredAt: now,
            createdByName: actor.name,
          },
        },
      },
    });
  }

  it('returns goods of an unmarked sale: the whole return goes back, no journal record, analytics net it', async (context) => {
    if (!fixture || !(await tracked())) return context.skip();
    await receive('5');
    const order = await sale('5');
    const [line] = order.items;
    const before = await revenue();
    const preview = await returns.preview(fixture.locationId, order.id, [
      { orderItemId: line.id, quantity: '5' },
    ]);
    expect(preview.refundAmount.toFixed(2)).toBe('50.00');
    expect(preview.refundSplit?.parts).toEqual([]);
    expect(preview.refundSplit?.unmarked.toFixed(2)).toBe('50.00');
    const { refundOperationId } = await returns.create(
      fixture.locationId,
      order.id,
      {
        idempotencyKey: `${MARK}-${randomUUID()}`,
        reason: 'Не подошёл',
        items: [{ orderItemId: line.id, quantity: '5' }],
      },
      actor,
    );
    expect(refundOperationId).toBeNull();
    expect(await db.paymentOperation.count({ where: { orderId: order.id } })).toBe(0);
    expect(before.minus(await revenue()).toFixed(2)).toBe('50.00');
  });

  it('returns goods of a half-marked sale: 30 card of 60, return 50 (10 due) - 20 to the card, 30 unmarked', async (context) => {
    if (!fixture || !(await tracked())) return context.skip();
    await receive('6');
    const order = await sale('6');
    const [line] = order.items;
    expect(order.totalAmount.toFixed(2)).toBe('60.00');
    await markCard(order.id, '30.00');
    const before = await revenue();
    const preview = await returns.preview(fixture.locationId, order.id, [
      { orderItemId: line.id, quantity: '5' },
    ]);
    expect(preview.refundSplit?.parts.map((part) => [part.method, part.amount.toFixed(2)])).toEqual([
      [PaymentMethod.CARD, '20.00'],
    ]);
    expect(preview.refundSplit?.unmarked.toFixed(2)).toBe('30.00');
    const { refundOperationId } = await returns.create(
      fixture.locationId,
      order.id,
      {
        idempotencyKey: `${MARK}-${randomUUID()}`,
        reason: 'Не подошёл',
        items: [{ orderItemId: line.id, quantity: '5' }],
      },
      actor,
    );
    const refunds = await db.payment.findMany({
      where: { operationId: refundOperationId!, type: PaymentType.REFUND },
    });
    expect(refunds.map((row) => [row.method, row.amount.toFixed(2)])).toEqual([
      [PaymentMethod.CARD, '20.00'],
    ]);
    expect(before.minus(await revenue()).toFixed(2)).toBe('50.00');
  });
});
