import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  BookingItemPriceAdjustment,
  OrderItemPriceAdjustment,
  OrderItemStatus,
  OrderItemType,
  OrderOperationType,
  OrderStatus,
  PriceAdjustmentKind,
  PriceValueType,
  Prisma,
  ProductStatus,
  ProductUnit,
} from '@prisma/client';
import { BookingStatus } from '../bookings/enums/booking-status.enum.js';
import { createHash } from 'crypto';
import {
  inTransaction,
  testDb,
} from '../../shared/database/transactions/testing/test-database.js';
import {
  OrderItemsConfirmed,
  OrderItemsReturned,
} from './events/order.events.js';
import { PrismaErrorCode } from '../../shared/database/errors/prisma-error-codes.js';
import { AppException } from '../../shared/exceptions/app.exception.js';
import { AuditActorRole } from '../audit/enums/audit-actor-role.enum.js';
import { BookingWithItems } from '../bookings/interfaces/booking-with-items.interface.js';
import { BookingVisitsService } from '../bookings/visits/services/booking-visits.service.js';
import { OrderPricingCalculator } from './calculators/order-pricing.calculator.js';
import { OrderTargetStatus } from './enums/order-target-status.enum.js';
import { OrderPriceAdjustmentData } from './interfaces/order-price-adjustment-data.interface.js';
import { OrderWithItems } from './interfaces/order-with-items.interface.js';
import { OrdersFacade } from './orders.facade.js';
import { OrderStateRules } from './rules/order-state.rules.js';
import { saleRequestHash } from './rules/sale-request-hash.js';
import { OrderEvents } from './services/order-events.service.js';
import { OrderFixedPriceSales } from './services/order-fixed-price-sales.service.js';
import { OrderSearchService } from './services/order-search.service.js';
import { OrderBookingSyncService } from './services/order-booking-sync.service.js';
import { OrderCreationService } from './services/order-creation.service.js';
import { OrderDraftMutationService } from './services/order-draft-mutation.service.js';
import { OrderDraftService } from './services/order-draft.service.js';
import { OrderPersistenceService } from './services/order-persistence.service.js';
import { OrderProductTransitionService } from './services/order-product-transition.service.js';
import { OrderReturnService } from './services/order-return.service.js';
import { OrderLockService } from './services/order-lock.service.js';
import { OrderPaymentService } from './services/order-payment.service.js';
import { IdempotentOperation } from './services/idempotent-operation.service.js';

const owner = { id: 'owner-1', name: 'Owner', role: AuditActorRole.OWNER };
const employee = { id: 'staff-1', name: 'Staff', role: AuditActorRole.STAFF };

function order(
  status: OrderStatus,
  itemStatus: OrderItemStatus = OrderItemStatus.DRAFT,
): OrderWithItems {
  const now = new Date('2026-10-01T10:00:00.000Z');
  return {
    id: 'order-1',
    number: 1,
    locationId: 'location-1',
    bookingId: null,
    idempotencyKey: null,
    clientId: null,
    clientName: null,
    clientPhone: null,
    currency: 'BYN',
    status,
    version: 1,
    occurredAt: now,
    listTotalAmount: new Prisma.Decimal(20),
    subtotalAmount: new Prisma.Decimal(15),
    discountTotal: new Prisma.Decimal(0),
    totalAmount: new Prisma.Decimal(15),
    note: null,
    promoCode: null,
    createdById: 'owner-1',
    createdByName: 'Owner',
    voidedAt: null,
    voidReason: null,
    createdAt: now,
    updatedAt: now,
    items: [
      {
        id: 'item-1',
        orderId: 'order-1',
        locationId: 'location-1',
        type: OrderItemType.PRODUCT,
        bookingItemId: null,
        status: itemStatus,
        catalogItemId: 'product-1',
        categoryId: null,
        productLocationId: 'product-location-1',
        productLocation: null,
        title: 'Shampoo',
        sku: 'SKU-1',
        unit: ProductUnit.PIECE,
        quantity: new Prisma.Decimal(1),
        baseUnitPrice: new Prisma.Decimal(20),
        listUnitPrice: new Prisma.Decimal(20),
        customUnitPrice: new Prisma.Decimal(15),
        unitPrice: new Prisma.Decimal(15),
        lineSubtotal: new Prisma.Decimal(15),
        discountTotal: new Prisma.Decimal(0),
        lineTotal: new Prisma.Decimal(15),
        unitCostSnapshot: null,
        lineCostSnapshot: null,
        sellerStaffId: null,
        sellerName: null,
        returnItems: [],
        priceAdjustments: [],
        discountChoice: null,
        discountChoiceRuleId: null,
        confirmedAt: itemStatus === OrderItemStatus.CONFIRMED ? now : null,
        occurredAt: itemStatus === OrderItemStatus.CONFIRMED ? now : null,
        createdAt: now,
      },
    ],
  };
}

/** `tx.order.update` of `refreshTotals`: the stored order with the written totals. */
function updatedWith(stored: OrderWithItems) {
  return ({ data }: { data: Partial<OrderWithItems> }) => ({
    ...stored,
    ...data,
    version: stored.version + 1,
  });
}

function expectTotals(
  result: OrderWithItems,
  expected: {
    listTotalAmount: string;
    subtotalAmount: string;
    discountTotal: string;
    totalAmount: string;
  },
) {
  expect({
    listTotalAmount: result.listTotalAmount.toFixed(2),
    subtotalAmount: result.subtotalAmount.toFixed(2),
    discountTotal: result.discountTotal.toFixed(2),
    totalAmount: result.totalAmount.toFixed(2),
  }).toEqual(expected);
}

function setup() {
  const tx = {
    $executeRaw: vi.fn().mockResolvedValue(1),
    $queryRaw: vi.fn().mockResolvedValue([]),
    order: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      delete: vi.fn(),
    },
    orderItem: {
      create: vi.fn(),
      createMany: vi.fn(),
      deleteMany: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    orderOperation: {
      create: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(null),
    },
    orderReturn: {
      create: vi.fn(),
      findUnique: vi.fn(),
    },
    orderItemPriceAdjustment: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    bookingItemPriceAdjustment: {
      findMany: vi.fn().mockResolvedValue([]),
    },
    auditLog: {
      create: vi.fn(),
    },
  };
  const db = {
    order: {
      create: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
      update: vi.fn(),
      upsert: vi.fn(),
    },
    $transaction: vi.fn((callback: (value: typeof tx) => unknown) =>
      callback(tx),
    ),
  };
  const products = { resolveForSale: vi.fn() };
  const inventory = {
    postSale: vi.fn(),
    reverse: vi.fn(),
  };
  const staff = { resolveForProductSale: vi.fn().mockResolvedValue([]) };
  const clients = { findInBrand: vi.fn() };
  const locations = {
    findById: vi.fn().mockResolvedValue({
      id: 'location-1',
      brandId: 'brand-1',
      currency: 'BYN',
    }),
    getLocale: vi
      .fn()
      .mockResolvedValue({ timezone: 'America/New_York', currency: 'USD' }),
  };
  const events = { publish: vi.fn() };
  const compute = new OrderPricingCalculator();
  const persistence = new OrderPersistenceService(testDb(db), compute);
  const drafts = new OrderDraftService(
    products as never,
    staff as never,
    clients as never,
    locations as never,
    compute,
  );
  // Pricing is stubbed: lines keep the stored price, the engine has its own specs.
  const productPricing = {
    repriceDrafts: vi.fn().mockResolvedValue({
      order: null,
      quote: null,
      lines: [],
      repricedIds: [],
    }),
    // Fresh prices equal the stored ones: the order comes back as it went in.
    priceForConfirmation: vi.fn((order: OrderWithItems) =>
      Promise.resolve({ order, repricedItemIds: [] as string[] }),
    ),
    lockLimits: vi.fn(),
  };
  const pricingPreview = { preview: vi.fn() };
  const audits = new OrderEvents(events as never);
  const bookingSync = new OrderBookingSyncService(
    locations as never,
    compute,
    drafts,
    persistence,
    audits,
    new BookingVisitsService(testDb(db)),
    productPricing as never,
    { nextForLocation: vi.fn().mockResolvedValue(1) } as never,
    testDb(db),
  );
  const stateAssertions = new OrderStateRules();
  const payments = {
    lockKeyForReplay: vi.fn().mockResolvedValue(null),
    lockUnusedKey: vi.fn(),
    record: vi.fn(),
    refund: vi.fn(),
    refundMarked: vi.fn().mockResolvedValue(null),
    void: vi.fn(),
    paidAmount: vi.fn().mockResolvedValue(new Prisma.Decimal(0)),
    hasOperations: vi.fn().mockResolvedValue(false),
    totalsByOrders: vi.fn().mockResolvedValue(new Map()),
    publish: vi.fn(),
  };
  const visits = { lockForOrder: vi.fn().mockResolvedValue(null) };
  const locks = new OrderLockService(persistence, visits as never);
  const idempotency = new IdempotentOperation(testDb(db));
  const orderPayments = new OrderPaymentService(
    locations as never,
    persistence,
    payments as never,
    stateAssertions,
    locks,
  );
  const transitions = new OrderProductTransitionService(
    products as never,
    inventory as never,
    staff as never,
    persistence,
    orderPayments,
    productPricing as never,
    { voidForSale: vi.fn(), soldAbonements: vi.fn() } as never,
    audits,
    idempotency,
    testDb(db),
  );
  const returns = new OrderReturnService(
    inventory as never,
    persistence,
    stateAssertions,
    locations as never,
    audits,
    payments as never,
    locks,
    idempotency,
    { preview: vi.fn().mockResolvedValue(null) } as never,
    testDb(db),
  );
  const creation = new OrderCreationService(
    testDb(db),
    drafts,
    persistence,
    transitions,
    audits,
    orderPayments,
    productPricing as never,
    new OrderFixedPriceSales({} as never, {} as never),
    idempotency,
    { nextForLocation: vi.fn().mockResolvedValue(1) } as never,
  );
  const mutations = new OrderDraftMutationService(
    locations as never,
    drafts,
    persistence,
    stateAssertions,
    audits,
    payments as never,
    productPricing as never,
    testDb(db),
  );
  const facade = new OrdersFacade(
    bookingSync,
    persistence,
    transitions,
    audits,
    pricingPreview as never,
    productPricing as never,
    {} as never,
  );
  const search = new OrderSearchService(locations as never, persistence, {} as never);
  // The controller calls the services; the tests call them through one object.
  const service = Object.assign(facade, {
    create: creation.create.bind(creation),
    update: mutations.update.bind(mutations),
    addDraftItems: mutations.addDraftItems.bind(mutations),
    getStatusCounts: search.getStatusCounts.bind(search),
    search: search.search.bind(search),
    changeStatus: async (
      locationId: string,
      orderId: string,
      _status: OrderTargetStatus,
      reason: string | undefined,
      actor: typeof owner,
    ) => (await transitions.void(locationId, orderId, reason, actor)).order,
    confirmItems: async (
      ...args: Parameters<typeof transitions.confirmItems>
    ) => (await transitions.confirmItems(...args)).order,
    createReturn: async (...args: Parameters<typeof returns.create>) =>
      (await returns.create(...args)).order,
  });
  return {
    service,
    db,
    tx,
    products,
    inventory,
    staff,
    events,
    locations,
    payments,
    productPricing,
  };
}

function product() {
  return {
    id: 'product-location-1',
    productId: 'product-1',
    locationId: 'location-1',
    retailPrice: new Prisma.Decimal(20),
    status: ProductStatus.ACTIVE,
    trackInventory: true,
    reorderLevel: new Prisma.Decimal(2),
    createdAt: new Date(),
    updatedAt: new Date(),
    product: {
      id: 'product-1',
      brandId: 'brand-1',
      categoryId: null,
      imageFileId: null,
      name: 'Shampoo',
      description: null,
      sku: 'SKU-1',
      barcode: null,
      unit: ProductUnit.PIECE,
      status: ProductStatus.ACTIVE,
      createdAt: new Date(),
      updatedAt: new Date(),
      category: null,
      imageFile: null,
    },
  };
}

function secondProduct() {
  return {
    ...product(),
    id: 'product-location-2',
    productId: 'product-2',
    retailPrice: new Prisma.Decimal(30),
    product: {
      ...product().product,
      id: 'product-2',
      name: 'Conditioner',
      sku: 'SKU-2',
    },
  };
}

function confirmItemsHash(
  locationId: string,
  orderId: string,
  itemIds: string[],
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        locationId,
        orderId,
        itemIds: [...itemIds].sort(),
        expectedTotal: '15.00',
        payment: null,
      }),
    )
    .digest('hex');
}

/** The booking as a completed visit. */
function completed<T>(booking: T): T {
  return { ...(booking as object), status: BookingStatus.COMPLETED } as T;
}

/** The booking as a visit that is no longer completed. */
function reopened<T>(booking: T): T {
  return { ...(booking as object), status: BookingStatus.CONFIRMED } as T;
}

/** The booking as a cancelled visit. */
function cancelled<T>(booking: T): T {
  return { ...(booking as object), status: BookingStatus.CANCELLED } as T;
}

/** Completed booking with one service item; its price layers default to a plain 1500.00. */
function bookingWithItem(
  item: Partial<BookingWithItems['items'][number]> = {},
) {
  return {
    id: 'booking-1',
    locationId: 'location-1',
    clientId: 'client-1',
    clientFirstName: 'Ann',
    clientLastName: 'Client',
    clientPhone: '+79000000000',
    endAt: new Date('2026-10-01T11:00:00.000Z'),
    items: [
      {
        id: 'booking-item-1',
        serviceId: 'service-1',
        serviceTitle: 'Haircut',
        basePrice: new Prisma.Decimal('1500.00'),
        staffPrice: new Prisma.Decimal('1500.00'),
        listPrice: new Prisma.Decimal('1500.00'),
        discountTotal: new Prisma.Decimal('0.00'),
        chargedPrice: new Prisma.Decimal('1500.00'),
        customPrice: null,
        staffId: 'staff-1',
        staffName: 'Anna',
        endAt: new Date('2026-10-01T11:00:00.000Z'),
        ...item,
      },
    ],
  } as never;
}

function bookingWithService(
  price: string,
  staffId = 'staff-1',
  staffName = 'Anna',
) {
  return bookingWithItem({
    customPrice: price === '1500.00' ? null : new Prisma.Decimal(price),
    staffId,
    staffName,
  });
}

/** Price layer of booking-item-1 as BookingVisitsService reads it. */
function bookingLayer(
  sortOrder: number,
  kind: PriceAdjustmentKind,
  amount: string,
  title: string,
): BookingItemPriceAdjustment {
  return {
    id: `booking-layer-${sortOrder}`,
    bookingItemId: 'booking-item-1',
    sortOrder,
    kind,
    ruleId: kind === PriceAdjustmentKind.STAFF ? null : `rule-${sortOrder}`,
    title,
    publicTitle: kind === PriceAdjustmentKind.PROMOTION ? title : null,
    valueType:
      kind === PriceAdjustmentKind.STAFF ? null : PriceValueType.AMOUNT,
    value:
      kind === PriceAdjustmentKind.STAFF
        ? null
        : new Prisma.Decimal(amount).abs(),
    amount: new Prisma.Decimal(amount),
  };
}

/** The same layer as the order line stores it. */
function lineLayer(layer: BookingItemPriceAdjustment, sortOrder: number) {
  return {
    sortOrder,
    kind: layer.kind,
    ruleId: layer.ruleId,
    title: layer.title,
    publicTitle: layer.publicTitle,
    valueType: layer.valueType,
    value: layer.value,
    amount: layer.amount,
  };
}

function attachStatefulBookingOrder(tx: ReturnType<typeof setup>['tx']) {
  const base = order(OrderStatus.ACTIVE);
  const state = {
    order: {
      ...base,
      bookingId: 'booking-1',
      listTotalAmount: new Prisma.Decimal(0),
      subtotalAmount: new Prisma.Decimal(0),
      discountTotal: new Prisma.Decimal(0),
      totalAmount: new Prisma.Decimal(0),
      items: [] as ReturnType<typeof order>['items'],
    },
    sequence: 0,
    /** Layers of the booking items, as stored on BookingItemPriceAdjustment. */
    bookingLayers: [] as BookingItemPriceAdjustment[],
    /** Layers written with the order lines, as stored on OrderItemPriceAdjustment. */
    lineLayers: [] as OrderItemPriceAdjustment[],
  };
  const decimal = (value: unknown) => new Prisma.Decimal(String(value));
  const inLayerOrder = <T extends { sortOrder: number }>(
    rows: T[],
    owner: (row: T) => string,
  ) =>
    [...rows].sort(
      (a, b) => owner(a).localeCompare(owner(b)) || a.sortOrder - b.sortOrder,
    );
  tx.bookingItemPriceAdjustment.findMany.mockImplementation(({ where }) =>
    Promise.resolve(
      inLayerOrder(
        state.bookingLayers.filter((row) =>
          where.bookingItemId.in.includes(row.bookingItemId),
        ),
        (row) => row.bookingItemId,
      ),
    ),
  );
  tx.orderItemPriceAdjustment.findMany.mockImplementation(({ where }) =>
    Promise.resolve(
      inLayerOrder(
        state.lineLayers.filter((row) =>
          where.orderItemId.in.includes(row.orderItemId),
        ),
        (row) => row.orderItemId,
      ),
    ),
  );
  tx.order.upsert.mockResolvedValue(undefined);
  tx.order.findUnique.mockImplementation(() => Promise.resolve(state.order));
  tx.order.findFirst.mockImplementation(() => Promise.resolve(state.order));
  tx.order.update.mockImplementation(({ data }) => {
    state.order = { ...state.order, ...data, items: state.order.items };
    return Promise.resolve(state.order);
  });
  tx.orderItem.create.mockImplementation(({ data }) => {
    state.sequence += 1;
    const row = {
      ...base.items[0],
      id: `service-item-${state.sequence}`,
      orderId: data.orderId,
      type: data.type,
      bookingItemId: data.bookingItemId ?? null,
      status: data.status,
      catalogItemId: data.catalogItemId ?? null,
      categoryId: null,
      productLocationId: null,
      title: data.title,
      sku: null,
      unit: null,
      quantity: decimal(data.quantity),
      baseUnitPrice: decimal(data.baseUnitPrice),
      listUnitPrice: decimal(data.listUnitPrice),
      customUnitPrice:
        data.customUnitPrice == null ? null : decimal(data.customUnitPrice),
      unitPrice: decimal(data.unitPrice),
      lineSubtotal: decimal(data.lineSubtotal),
      discountTotal: decimal(data.discountTotal ?? 0),
      lineTotal: decimal(data.lineTotal),
      unitCostSnapshot: null,
      lineCostSnapshot: null,
      sellerStaffId: data.sellerStaffId ?? null,
      sellerName: data.sellerName ?? null,
      returnItems: [],
      priceAdjustments: [],
      discountChoice: null,
      discountChoiceRuleId: null,
      confirmedAt: data.confirmedAt ?? null,
      occurredAt: data.occurredAt ?? null,
      createdAt: new Date(`2026-10-01T10:00:0${state.sequence}.000Z`),
    };
    state.order.items.push(row);
    const layers: OrderPriceAdjustmentData[] =
      data.priceAdjustments?.create ?? [];
    for (const layer of layers)
      state.lineLayers.push({
        id: `line-layer-${state.lineLayers.length + 1}`,
        orderItemId: row.id,
        sortOrder: layer.sortOrder,
        kind: layer.kind,
        ruleId: layer.ruleId,
        title: layer.title,
        publicTitle: layer.publicTitle,
        valueType: layer.valueType,
        value: layer.value === null ? null : decimal(layer.value),
        amount: decimal(layer.amount),
      });
    return Promise.resolve(row);
  });
  tx.orderItem.updateMany.mockImplementation(({ where, data }) => {
    let count = 0;
    const ids = where.id?.in ? new Set(where.id.in) : null;
    for (const item of state.order.items) {
      const matches =
        ids?.has(item.id) ??
        (item.orderId === where.orderId &&
          item.type === where.type &&
          item.status === where.status);
      if (!matches) continue;
      Object.assign(item, data);
      count += 1;
    }
    return Promise.resolve({ count });
  });
  return state;
}

describe('OrdersFacade', () => {
  it('counts orders by inclusive calendar days in the location timezone', async () => {
    const { service, db, locations } = setup();
    db.order.groupBy.mockResolvedValue([]);

    await service.getStatusCounts('location-1', {
      dateFrom: '2026-11-01',
      dateTo: '2026-11-30',
    });

    expect(locations.getLocale).toHaveBeenCalledWith('location-1');
    expect(db.order.groupBy.mock.calls[0][0].where.AND).toEqual([
      {
        occurredAt: {
          gte: new Date('2026-11-01T04:00:00.000Z'),
          lt: new Date('2026-12-01T05:00:00.000Z'),
        },
      },
    ]);
  });

  it('does not resolve the timezone without calendar-day filters', async () => {
    const { service, db, locations } = setup();
    db.order.groupBy.mockResolvedValue([]);

    await service.getStatusCounts('location-1', {
      from: '2026-11-01T00:00:00.000Z',
    });

    expect(locations.getLocale).not.toHaveBeenCalled();
    expect(db.order.groupBy.mock.calls[0][0].where.AND).toBeUndefined();
  });

  it('keeps owner custom price separate from discounts', async () => {
    const { service, tx, products, inventory, events } = setup();
    products.resolveForSale.mockResolvedValue([product()]);
    tx.order.create.mockResolvedValue({ id: 'order-1' });
    tx.order.findFirst.mockResolvedValue(order(OrderStatus.ACTIVE));
    tx.order.update.mockResolvedValue(order(OrderStatus.ACTIVE));

    await service.create(
      'location-1',
      {
        items: [
          {
            productId: 'product-1',
            quantity: '1.000',
            customUnitPrice: '15.00',
          },
        ],
      },
      owner,
      true,
    );

    const data = tx.order.create.mock.calls[0][0].data;
    expect(data.items.create[0]).toEqual(
      expect.objectContaining({
        listUnitPrice: expect.objectContaining({}),
        customUnitPrice: expect.objectContaining({}),
        discountTotal: expect.objectContaining({}),
      }),
    );
    expect(data.subtotalAmount.toFixed(2)).toBe('15.00');
    expect(data.discountTotal.toFixed(2)).toBe('0.00');
    expect(data.totalAmount.toFixed(2)).toBe('15.00');
    expect(inventory.postSale).not.toHaveBeenCalled();
  });

  it('rejects custom price creation by staff', async () => {
    const { service, db } = setup();

    await expect(
      service.create(
        'location-1',
        {
          items: [
            {
              productId: 'product-1',
              quantity: '1.000',
              customUnitPrice: '15.00',
            },
          ],
        },
        employee,
        false,
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it('rejects fractional quantities for piece products', async () => {
    const { service, db, products } = setup();
    products.resolveForSale.mockResolvedValue([product()]);

    const error = await service
      .create(
        'location-1',
        {
          items: [{ productId: 'product-1', quantity: '0.500' }],
        },
        owner,
        true,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_QUANTITY_MUST_BE_WHOLE',
    );
    expect(db.order.create).not.toHaveBeenCalled();
  });

  it('creates and confirms a multi-item product sale atomically', async () => {
    const { service, tx, products, staff, inventory, events, productPricing } =
      setup();
    const now = new Date('2026-10-01T10:00:00.000Z');
    const base = order(OrderStatus.ACTIVE);
    const draftOrder = {
      ...base,
      idempotencyKey: 'sale-key-1',
      totalAmount: new Prisma.Decimal(70),
      occurredAt: now,
      items: [
        {
          ...base.items[0],
          id: 'item-1',
          status: OrderItemStatus.DRAFT,
          catalogItemId: 'product-1',
          productLocationId: 'product-location-1',
          title: 'Shampoo',
          sku: 'SKU-1',
          quantity: new Prisma.Decimal(2),
          listUnitPrice: new Prisma.Decimal(20),
          customUnitPrice: null,
          unitPrice: new Prisma.Decimal(20),
          lineSubtotal: new Prisma.Decimal(40),
          lineTotal: new Prisma.Decimal(40),
          sellerStaffId: 'staff-1',
          sellerName: 'Seller',
        },
        {
          ...base.items[0],
          id: 'item-2',
          status: OrderItemStatus.DRAFT,
          catalogItemId: 'product-2',
          productLocationId: 'product-location-2',
          title: 'Conditioner',
          sku: 'SKU-2',
          quantity: new Prisma.Decimal(1),
          listUnitPrice: new Prisma.Decimal(30),
          customUnitPrice: null,
          unitPrice: new Prisma.Decimal(30),
          lineSubtotal: new Prisma.Decimal(30),
          lineTotal: new Prisma.Decimal(30),
          sellerStaffId: null,
          sellerName: null,
        },
      ],
    };
    // Confirmation priced item-1 again with a 10% promotion: the header still holds the
    // draft totals (70.00), the lines are discounted.
    const confirmedOrder = {
      ...draftOrder,
      items: draftOrder.items.map((item) => ({
        ...item,
        status: OrderItemStatus.CONFIRMED,
        confirmedAt: now,
        occurredAt: now,
        ...(item.id === 'item-1'
          ? {
              unitPrice: new Prisma.Decimal(18),
              discountTotal: new Prisma.Decimal(4),
              lineTotal: new Prisma.Decimal(36),
            }
          : {}),
      })),
    };
    products.resolveForSale.mockResolvedValue([product(), secondProduct()]);
    staff.resolveForProductSale.mockResolvedValue([
      { id: 'staff-1', name: 'Seller' },
    ]);
    productPricing.priceForConfirmation.mockResolvedValueOnce({
      order: {
        ...confirmedOrder,
        items: confirmedOrder.items.map((item) => ({
          ...item,
          status: OrderItemStatus.DRAFT,
        })),
      },
      repricedItemIds: ['item-1'],
    });
    tx.order.update.mockImplementation(updatedWith(confirmedOrder));
    tx.order.create.mockResolvedValue(draftOrder);
    inventory.postSale.mockResolvedValue([
      {
        orderItemId: 'item-1',
        unitCost: new Prisma.Decimal(5),
        lineCost: new Prisma.Decimal(10),
      },
      {
        orderItemId: 'item-2',
        unitCost: null,
        lineCost: null,
      },
    ]);

    const result = await service.create(
      'location-1',
      {
        confirmImmediately: true,
        expectedTotal: '15.00',
        idempotencyKey: 'sale-key-1',
        items: [
          {
            productId: 'product-1',
            quantity: '2.000',
            sellerStaffId: 'staff-1',
          },
          { productId: 'product-2', quantity: '1.000' },
        ],
      },
      owner,
      true,
    );

    expect(result.items.map((item) => item.status)).toEqual([
      OrderItemStatus.CONFIRMED,
      OrderItemStatus.CONFIRMED,
    ]);
    expect(tx.order.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          locationId: 'location-1',
          idempotencyKey: 'sale-key-1',
        }),
      }),
    );
    // The key is locked before it is looked up, and stored with the sale.
    expect(tx.$executeRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.orderOperation.findUnique.mock.invocationCallOrder[0],
    );
    expect(tx.orderOperation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        locationId: 'location-1',
        orderId: draftOrder.id,
        idempotencyKey: 'sale-key-1',
        operationType: OrderOperationType.SALE,
        resultRef: { paymentOperationId: null },
      }),
    });
    expect(inventory.postSale).toHaveBeenCalledWith(
      'location-1',
      'order-1',
      now,
      expect.arrayContaining([
        expect.objectContaining({
          orderItemId: 'item-1',
          quantity: '2',
          trackInventory: true,
        }),
        expect.objectContaining({
          orderItemId: 'item-2',
          quantity: '1',
        }),
      ]),
      { adjustMissingStock: null },
    );
    expect(events.publish).toHaveBeenCalledWith(
      OrderItemsConfirmed,
      expect.objectContaining({ data: { orderId: 'order-1', clientId: null } }),
    );
    expect(tx.orderItem.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['item-1', 'item-2'] } },
      data: {
        status: OrderItemStatus.CONFIRMED,
        confirmedAt: now,
        occurredAt: now,
      },
    });
    // The header follows the discounted lines, not the draft totals.
    expectTotals(result, {
      listTotalAmount: '70.00',
      subtotalAmount: '70.00',
      discountTotal: '4.00',
      totalAmount: '66.00',
    });
    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-1' },
        data: expect.objectContaining({ version: { increment: 1 } }),
      }),
    );
    expect(events.publish).toHaveBeenCalled();
  });

  it('rejects fractional quantities for immediate piece product sales', async () => {
    const { service, tx, products, inventory, events } = setup();
    products.resolveForSale.mockResolvedValue([product()]);
    tx.order.findFirst.mockResolvedValueOnce(null);

    const error = await service
      .create(
        'location-1',
        {
          confirmImmediately: true,
          expectedTotal: '15.00',
          idempotencyKey: 'sale-key-1',
          items: [{ productId: 'product-1', quantity: '0.500' }],
        },
        owner,
        true,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_QUANTITY_MUST_BE_WHOLE',
    );
    expect(tx.order.upsert).not.toHaveBeenCalled();
    expect(inventory.postSale).not.toHaveBeenCalled();
  });

  it('returns an existing confirmed sale on idempotent retry', async () => {
    const { service, tx, products, inventory, events } = setup();
    const existing = {
      ...order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED),
      idempotencyKey: 'sale-key-1',
    };
    tx.orderOperation.findUnique.mockResolvedValueOnce({
      orderId: 'order-1',
      operationType: OrderOperationType.SALE,
      requestHash: saleRequestHash('location-1', {
        expectedTotal: '15.00',
        items: [{ productId: 'product-1', quantity: '1.000' }],
      }),
      resultRef: { paymentOperationId: null },
    });
    tx.order.findFirst.mockResolvedValueOnce(existing);

    const result = await service.create(
      'location-1',
      {
        confirmImmediately: true,
        expectedTotal: '15.00',
        idempotencyKey: 'sale-key-1',
        items: [{ productId: 'product-1', quantity: '1.000' }],
      },
      owner,
      true,
    );

    expect(result).toBe(existing);
    expect(products.resolveForSale).not.toHaveBeenCalled();
    expect(tx.order.create).not.toHaveBeenCalled();
    expect(tx.orderOperation.create).not.toHaveBeenCalled();
    expect(inventory.postSale).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it.each([
    { operationType: OrderOperationType.SALE, requestHash: 'different' },
    {
      operationType: OrderOperationType.CONFIRM_PRODUCT_ITEMS,
      requestHash: saleRequestHash('location-1', {
        expectedTotal: '15.00',
        items: [{ productId: 'product-1', quantity: '2.000' }],
      }),
    },
  ])('rejects a reused sale key with another request: %j', async (stored) => {
    const { service, tx, inventory, events } = setup();
    tx.orderOperation.findUnique.mockResolvedValueOnce({
      ...stored,
      orderId: 'order-1',
      resultRef: {},
    });
    await expect(
      service.create(
        'location-1',
        {
          confirmImmediately: true,
          expectedTotal: '15.00',
          idempotencyKey: 'sale-key-1',
          items: [{ productId: 'product-1', quantity: '2.000' }],
        },
        owner,
        true,
      ),
    ).rejects.toMatchObject({
      errorCode: 'ORDER_IDEMPOTENCY_CONFLICT',
      status: 409,
      payload: { orderId: 'order-1' },
    });
    expect(tx.order.create).not.toHaveBeenCalled();
    expect(inventory.postSale).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('requires an idempotency key for immediate product sales', async () => {
    const { service, tx } = setup();

    await expect(
      service.create(
        'location-1',
        {
          confirmImmediately: true,
          expectedTotal: '15.00',
          items: [{ productId: 'product-1', quantity: '1.000' }],
        },
        owner,
        true,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(tx.order.upsert).not.toHaveBeenCalled();
  });

  it('does not confirm any item when immediate sale stock posting fails', async () => {
    const { service, tx, products, inventory, events } = setup();
    const draftOrder = {
      ...order(OrderStatus.ACTIVE),
      idempotencyKey: 'sale-key-1',
      items: [
        {
          ...order(OrderStatus.ACTIVE).items[0],
          id: 'item-1',
          status: OrderItemStatus.DRAFT,
          catalogItemId: 'product-1',
          productLocationId: 'product-location-1',
        },
      ],
    };
    products.resolveForSale.mockResolvedValue([product()]);
    tx.order.findFirst
      .mockResolvedValueOnce(draftOrder)
      .mockResolvedValueOnce(draftOrder);
    tx.order.create.mockResolvedValue(draftOrder);
    inventory.postSale.mockRejectedValue(new Error('insufficient stock'));

    await expect(
      service.create(
        'location-1',
        {
          confirmImmediately: true,
          expectedTotal: '15.00',
          idempotencyKey: 'sale-key-1',
          items: [{ productId: 'product-1', quantity: '1.000' }],
        },
        owner,
        true,
      ),
    ).rejects.toThrow('insufficient stock');

    expect(tx.orderItem.updateMany).not.toHaveBeenCalled();
  });

  it('rejects voiding an order linked to a booking', async () => {
    const { service, tx, inventory, events } = setup();
    tx.order.findFirst.mockResolvedValue({
      ...order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED),
      bookingId: 'booking-1',
    });

    const error = await service
      .changeStatus(
        'location-1',
        'order-1',
        OrderTargetStatus.VOIDED,
        'wrong order',
        owner,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_LINKED_BOOKING_VOID_NOT_ALLOWED',
    );
    expect(inventory.reverse).not.toHaveBeenCalled();
    expect(tx.orderItem.updateMany).not.toHaveBeenCalled();
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('preserves an owner custom price when staff replaces an open order', async () => {
    const { service, tx, products } = setup();
    tx.order.findFirst.mockResolvedValue(order(OrderStatus.ACTIVE));
    tx.order.update.mockResolvedValue(order(OrderStatus.ACTIVE));
    products.resolveForSale.mockResolvedValue([product()]);

    await service.update(
      'location-1',
      'order-1',
      {
        version: 1,
        items: [{ productId: 'product-1', quantity: '2.000' }],
      },
      employee,
      false,
    );

    const item = tx.orderItem.create.mock.calls[0][0].data;
    expect(item.customUnitPrice.toFixed(2)).toBe('15.00');
    expect(item.unitPrice.toFixed(2)).toBe('15.00');
    expect(item.lineTotal.toFixed(2)).toBe('30.00');
  });

  it('updates draft product items in a partially confirmed order without touching confirmed lines', async () => {
    const { service, tx, products, events } = setup();
    const active = order(OrderStatus.ACTIVE);
    const confirmedService = {
      ...active.items[0],
      id: 'service-item-1',
      type: OrderItemType.SERVICE,
      bookingItemId: 'booking-item-1',
      status: OrderItemStatus.CONFIRMED,
      catalogItemId: 'service-1',
      productLocationId: null,
      title: 'Haircut',
      quantity: new Prisma.Decimal(1),
      listUnitPrice: new Prisma.Decimal(50),
      unitPrice: new Prisma.Decimal(50),
      lineSubtotal: new Prisma.Decimal(50),
      lineTotal: new Prisma.Decimal(50),
    };
    const draftProduct = {
      ...active.items[0],
      id: 'draft-product-1',
      status: OrderItemStatus.DRAFT,
      catalogItemId: 'product-1',
      productLocationId: 'product-location-1',
      title: 'Shampoo',
      quantity: new Prisma.Decimal(1),
      lineTotal: new Prisma.Decimal(15),
    };
    const locked = {
      ...active,
      bookingId: 'booking-1',
      clientId: 'client-1',
      clientName: 'Ann Client',
      clientPhone: '+79000000000',
      items: [confirmedService, draftProduct],
    };
    const refreshed = {
      ...locked,
      items: [
        confirmedService,
        {
          ...draftProduct,
          quantity: new Prisma.Decimal(2),
          lineSubtotal: new Prisma.Decimal(30),
          lineTotal: new Prisma.Decimal(30),
        },
        {
          ...active.items[0],
          id: 'draft-product-2',
          catalogItemId: 'product-2',
          productLocationId: 'product-location-2',
          title: 'Conditioner',
          quantity: new Prisma.Decimal(1),
          listUnitPrice: new Prisma.Decimal(30),
          unitPrice: new Prisma.Decimal(30),
          lineSubtotal: new Prisma.Decimal(30),
          lineTotal: new Prisma.Decimal(30),
        },
      ],
    };
    tx.order.findFirst
      .mockResolvedValueOnce(locked)
      .mockResolvedValueOnce(refreshed);
    tx.order.update.mockResolvedValueOnce(locked).mockResolvedValueOnce({
      ...refreshed,
      totalAmount: new Prisma.Decimal(110),
    });
    products.resolveForSale.mockResolvedValue([product(), secondProduct()]);

    const result = await service.update(
      'location-1',
      'order-1',
      {
        version: 1,
        items: [
          { id: 'draft-product-1', productId: 'product-1', quantity: '2.000' },
          { productId: 'product-2', quantity: '1.000' },
        ],
      },
      owner,
      true,
    );

    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: 'draft-product-1' },
      data: expect.objectContaining({
        type: OrderItemType.PRODUCT,
        catalogItemId: 'product-1',
      }),
    });
    expect(tx.orderItem.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        orderId: 'order-1',
        type: OrderItemType.PRODUCT,
        catalogItemId: 'product-2',
      }),
    });
    expect(tx.orderItem.deleteMany).not.toHaveBeenCalled();
    expect(tx.order.updateMany).toHaveBeenCalledWith({
      where: { id: 'order-1', version: 1 },
      data: { version: { increment: 1 } },
    });
    expect(result.items.find((item) => item.id === 'service-item-1')).toEqual(
      expect.objectContaining({ status: OrderItemStatus.CONFIRMED }),
    );
    expect(events.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: 'ORDER_UPDATED',
          payload: expect.objectContaining({
            itemChanges: expect.objectContaining({
              added: [expect.objectContaining({ productId: 'product-2' })],
              changed: [
                expect.objectContaining({ orderItemId: 'draft-product-1' }),
              ],
            }),
          }),
        }),
      }),
    );
  });

  it('merges an added product into an existing draft product item', async () => {
    const { service, tx, products, events } = setup();
    const active = order(OrderStatus.ACTIVE);
    const refreshed = {
      ...active,
      listTotalAmount: new Prisma.Decimal(40),
      subtotalAmount: new Prisma.Decimal(30),
      totalAmount: new Prisma.Decimal(30),
      items: [
        {
          ...active.items[0],
          quantity: new Prisma.Decimal(2),
          lineSubtotal: new Prisma.Decimal(30),
          lineTotal: new Prisma.Decimal(30),
        },
      ],
    };
    tx.order.findFirst
      .mockResolvedValueOnce(active)
      .mockResolvedValueOnce(refreshed);
    tx.order.update.mockResolvedValue(refreshed);
    products.resolveForSale.mockResolvedValue([product()]);

    await service.addDraftItems(
      'location-1',
      'order-1',
      { items: [{ productId: 'product-1', quantity: '1.000' }] },
      owner,
      true,
    );

    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: 'item-1' },
      data: expect.objectContaining({
        catalogItemId: 'product-1',
        quantity: '2.000',
        customUnitPrice: expect.objectContaining({}),
        lineTotal: expect.objectContaining({}),
      }),
    });
    const updateData = tx.orderItem.update.mock.calls[0][0].data;
    expect(updateData.customUnitPrice.toFixed(2)).toBe('15.00');
    expect(updateData.lineTotal.toFixed(2)).toBe('30.00');
    expect(tx.orderItem.createMany).not.toHaveBeenCalled();
    expect(events.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: 'ORDER_UPDATED',
          payload: expect.objectContaining({
            itemChanges: expect.objectContaining({
              added: [],
              changed: [
                expect.objectContaining({
                  orderItemId: 'item-1',
                  before: expect.objectContaining({ quantity: '1.000' }),
                  after: expect.objectContaining({ quantity: '2.000' }),
                }),
              ],
            }),
          }),
        }),
      }),
    );
  });

  it('adds a new draft item when the same product is already confirmed', async () => {
    const { service, tx, products } = setup();
    const confirmed = order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED);
    const refreshed = {
      ...confirmed,
      items: [
        ...confirmed.items,
        {
          ...confirmed.items[0],
          id: 'item-2',
          status: OrderItemStatus.DRAFT,
          confirmedAt: null,
          occurredAt: null,
        },
      ],
    };
    tx.order.findFirst
      .mockResolvedValueOnce(confirmed)
      .mockResolvedValueOnce(refreshed);
    tx.order.update.mockResolvedValue(refreshed);
    products.resolveForSale.mockResolvedValue([product()]);

    await service.addDraftItems(
      'location-1',
      'order-1',
      { items: [{ productId: 'product-1', quantity: '1.000' }] },
      owner,
      true,
    );

    expect(tx.orderItem.update).not.toHaveBeenCalled();
    expect(tx.orderItem.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          orderId: 'order-1',
          type: OrderItemType.PRODUCT,
          catalogItemId: 'product-1',
        }),
      ],
    });
  });

  it('rejects adding fractional quantities for piece products', async () => {
    const { service, tx, products } = setup();
    tx.order.findFirst.mockResolvedValue(order(OrderStatus.ACTIVE));
    products.resolveForSale.mockResolvedValue([product()]);

    const error = await service
      .addDraftItems(
        'location-1',
        'order-1',
        { items: [{ productId: 'product-1', quantity: '0.500' }] },
        owner,
        true,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_QUANTITY_MUST_BE_WHOLE',
    );
    expect(tx.orderItem.update).not.toHaveBeenCalled();
    expect(tx.orderItem.createMany).not.toHaveBeenCalled();
  });

  it('updates a draft item for a product that also has a confirmed line', async () => {
    const { service, tx, products } = setup();
    const active = order(OrderStatus.ACTIVE);
    const confirmedProduct = {
      ...active.items[0],
      id: 'confirmed-product-1',
      status: OrderItemStatus.CONFIRMED,
      confirmedAt: new Date('2026-10-01T10:00:00.000Z'),
      occurredAt: new Date('2026-10-01T10:00:00.000Z'),
    };
    const draftProduct = {
      ...active.items[0],
      id: 'draft-product-1',
      status: OrderItemStatus.DRAFT,
      confirmedAt: null,
      occurredAt: null,
    };
    const locked = { ...active, items: [confirmedProduct, draftProduct] };
    const refreshed = {
      ...locked,
      items: [
        confirmedProduct,
        {
          ...draftProduct,
          quantity: new Prisma.Decimal(2),
          lineSubtotal: new Prisma.Decimal(30),
          lineTotal: new Prisma.Decimal(30),
        },
      ],
    };
    tx.order.findFirst
      .mockResolvedValueOnce(locked)
      .mockResolvedValueOnce(refreshed);
    tx.order.update
      .mockResolvedValueOnce(locked)
      .mockResolvedValueOnce(refreshed);
    products.resolveForSale.mockResolvedValue([product()]);

    await service.update(
      'location-1',
      'order-1',
      {
        version: 1,
        items: [
          { id: 'draft-product-1', productId: 'product-1', quantity: '2.000' },
        ],
      },
      owner,
      true,
    );

    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: 'draft-product-1' },
      data: expect.objectContaining({
        catalogItemId: 'product-1',
        quantity: '2.000',
      }),
    });
  });

  it('rejects editing a confirmed product item by id', async () => {
    const { service, tx, products } = setup();
    tx.order.findFirst.mockResolvedValue(
      order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED),
    );

    const error = await service
      .update(
        'location-1',
        'order-1',
        {
          version: 1,
          items: [{ id: 'item-1', productId: 'product-1', quantity: '2.000' }],
        },
        owner,
        true,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('ORDER_ITEM_IMMUTABLE');
    expect(products.resolveForSale).not.toHaveBeenCalled();
    expect(tx.orderItem.update).not.toHaveBeenCalled();
  });

  it('rejects a stale order update version before resolving products', async () => {
    const { service, tx, products } = setup();
    tx.order.findFirst.mockResolvedValue({
      ...order(OrderStatus.ACTIVE),
      version: 2,
    });

    const error = await service
      .update(
        'location-1',
        'order-1',
        {
          version: 1,
          items: [{ id: 'item-1', productId: 'product-1', quantity: '2.000' }],
        },
        owner,
        true,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('ORDER_CHANGED');
    expect(products.resolveForSale).not.toHaveBeenCalled();
    expect(tx.orderItem.update).not.toHaveBeenCalled();
  });

  it('rejects an order update when the version changes during save', async () => {
    const { service, tx, products } = setup();
    tx.order.findFirst.mockResolvedValue(order(OrderStatus.ACTIVE));
    tx.order.updateMany.mockResolvedValueOnce({ count: 0 });

    const error = await service
      .update(
        'location-1',
        'order-1',
        {
          version: 1,
          items: [{ id: 'item-1', productId: 'product-1', quantity: '2.000' }],
        },
        owner,
        true,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('ORDER_CHANGED');
    expect(products.resolveForSale).not.toHaveBeenCalled();
    expect(tx.orderItem.update).not.toHaveBeenCalled();
  });

  it('removes only draft product items from a booking order', async () => {
    const { service, tx } = setup();
    const active = order(OrderStatus.ACTIVE);
    const draftProduct = {
      ...active.items[0],
      id: 'draft-product-1',
      status: OrderItemStatus.DRAFT,
      catalogItemId: 'product-1',
    };
    const confirmedProduct = {
      ...active.items[0],
      id: 'confirmed-product-1',
      status: OrderItemStatus.CONFIRMED,
      catalogItemId: 'product-2',
    };
    const bookingOrder = {
      ...active,
      bookingId: 'booking-1',
      items: [draftProduct, confirmedProduct],
    };
    tx.order.findUnique.mockResolvedValue(bookingOrder);
    tx.order.findFirst.mockResolvedValue({
      ...bookingOrder,
      items: [confirmedProduct],
    });
    tx.order.update.mockResolvedValue({
      ...bookingOrder,
      items: [confirmedProduct],
    });

    const removed = await inTransaction(tx, () =>
      service.syncForBooking(
        cancelled({
          id: 'booking-1',
          locationId: 'location-1',
        } as never),
        owner,
      ),
    );

    expect(tx.orderItem.deleteMany).toHaveBeenCalledWith({
      where: {
        id: { in: ['draft-product-1'] },
        status: OrderItemStatus.DRAFT,
      },
    });
    expect(removed).toEqual([
      expect.objectContaining({
        orderItemId: 'draft-product-1',
        productId: 'product-1',
      }),
    ]);
  });

  it('rejects blank group confirmation idempotency keys', async () => {
    const { service, locations, db } = setup();

    await expect(
      service.confirmItems(
        'location-1',
        'order-1',
        { itemIds: ['item-1'], expectedTotal: '15.00', idempotencyKey: '' },
        owner,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(locations.findById).not.toHaveBeenCalled();
    expect(db.$transaction).not.toHaveBeenCalled();
  });

  it('confirms multiple draft product items atomically', async () => {
    const { service, tx, products, staff, inventory, events, productPricing } =
      setup();
    const active = order(OrderStatus.ACTIVE);
    const draftOrder = {
      ...active,
      items: [
        {
          ...active.items[0],
          id: 'item-1',
          catalogItemId: 'product-1',
          productLocationId: 'product-location-1',
          sellerStaffId: 'staff-1',
          sellerName: 'Seller',
        },
        {
          ...active.items[0],
          id: 'item-2',
          catalogItemId: 'product-2',
          productLocationId: 'product-location-2',
          title: 'Conditioner',
          sku: 'SKU-2',
          listUnitPrice: new Prisma.Decimal(30),
          unitPrice: new Prisma.Decimal(30),
          lineSubtotal: new Prisma.Decimal(30),
          lineTotal: new Prisma.Decimal(30),
          customUnitPrice: null,
          sellerStaffId: null,
          sellerName: null,
        },
      ],
    };
    // Confirmation priced item-2 again with a 10% promotion.
    const confirmedOrder = {
      ...draftOrder,
      items: draftOrder.items.map((item) => ({
        ...item,
        status: OrderItemStatus.CONFIRMED,
        ...(item.id === 'item-2'
          ? {
              unitPrice: new Prisma.Decimal(27),
              discountTotal: new Prisma.Decimal(3),
              lineTotal: new Prisma.Decimal(27),
            }
          : {}),
      })),
    };
    tx.order.findFirst.mockResolvedValueOnce(draftOrder);
    productPricing.priceForConfirmation.mockResolvedValueOnce({
      order: {
        ...confirmedOrder,
        items: confirmedOrder.items.map((item) => ({
          ...item,
          status: OrderItemStatus.DRAFT,
        })),
      },
      repricedItemIds: ['item-2'],
    });
    tx.order.update.mockImplementation(updatedWith(confirmedOrder));
    products.resolveForSale.mockResolvedValue([product(), secondProduct()]);
    staff.resolveForProductSale.mockResolvedValue([
      { id: 'staff-1', name: 'Seller' },
    ]);
    inventory.postSale.mockResolvedValue([
      {
        orderItemId: 'item-1',
        unitCost: new Prisma.Decimal(5),
        lineCost: new Prisma.Decimal(5),
      },
      {
        orderItemId: 'item-2',
        unitCost: null,
        lineCost: null,
      },
    ]);

    const result = await service.confirmItems(
      'location-1',
      'order-1',
      {
        itemIds: ['item-1', 'item-2'],
        expectedTotal: '42.00',
        idempotencyKey: 'confirm-key-1',
      },
      owner,
    );

    expect(result.items.map((item) => item.status)).toEqual([
      OrderItemStatus.CONFIRMED,
      OrderItemStatus.CONFIRMED,
    ]);
    // Custom price 15.00 on item-1, a 3.00 discount on item-2: the header follows the lines.
    expectTotals(result, {
      listTotalAmount: '50.00',
      subtotalAmount: '45.00',
      discountTotal: '3.00',
      totalAmount: '42.00',
    });
    expect(tx.orderOperation.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        locationId: 'location-1',
        orderId: 'order-1',
        idempotencyKey: 'confirm-key-1',
        operationType: OrderOperationType.CONFIRM_PRODUCT_ITEMS,
        resultRef: { paymentOperationId: null },
      }),
    });
    expect(inventory.postSale).toHaveBeenCalledWith(
      'location-1',
      'order-1',
      expect.any(Date),
      expect.arrayContaining([
        expect.objectContaining({ orderItemId: 'item-1' }),
        expect.objectContaining({ orderItemId: 'item-2' }),
      ]),
      { adjustMissingStock: null },
    );
    // One heavy read of the order and one write that returns it (docs/refactoring-plan.md, F5).
    expect(tx.order.findFirst).toHaveBeenCalledTimes(1);
    expect(tx.order.update).toHaveBeenCalledTimes(1);
    expect(tx.order.findUnique).not.toHaveBeenCalled();
    // The cost snapshots in one statement, not one update per line.
    expect(tx.orderItem.update).not.toHaveBeenCalled();
    expect(events.publish).toHaveBeenCalledWith(
      OrderItemsConfirmed,
      expect.objectContaining({ data: { orderId: 'order-1', clientId: null } }),
    );
    expect(tx.orderItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['item-1', 'item-2'] } },
        data: expect.objectContaining({ status: OrderItemStatus.CONFIRMED }),
      }),
    );
    expect(events.publish).toHaveBeenCalled();
    // Lock order: the limited promotions before the order, as a booking edit takes them.
    const orderLock = tx.$queryRaw.mock.calls.findIndex((call) =>
      JSON.stringify(call).includes('FROM \\"Order\\"'),
    );
    expect(orderLock).toBeGreaterThanOrEqual(0);
    expect(productPricing.lockLimits).toHaveBeenCalledWith('location-1');
    expect(productPricing.lockLimits.mock.invocationCallOrder[0]).toBeLessThan(
      tx.$queryRaw.mock.invocationCallOrder[orderLock],
    );
  });

  it('confirms only selected draft products and leaves the rest untouched', async () => {
    const { service, tx, products, inventory, events } = setup();
    const active = order(OrderStatus.ACTIVE);
    const draftOrder = {
      ...active,
      items: [
        { ...active.items[0], id: 'item-1', catalogItemId: 'product-1' },
        {
          ...active.items[0],
          id: 'item-2',
          catalogItemId: 'product-2',
          productLocationId: 'product-location-2',
        },
      ],
    };
    const partlyConfirmed = {
      ...draftOrder,
      items: [
        { ...draftOrder.items[0], status: OrderItemStatus.CONFIRMED },
        draftOrder.items[1],
      ],
    };
    tx.order.findFirst
      .mockResolvedValueOnce(draftOrder)
      .mockResolvedValueOnce(draftOrder)
      .mockResolvedValueOnce(partlyConfirmed);
    tx.order.update.mockImplementation(updatedWith(partlyConfirmed));
    products.resolveForSale.mockResolvedValue([product()]);
    inventory.postSale.mockResolvedValue([
      {
        orderItemId: 'item-1',
        unitCost: null,
        lineCost: null,
      },
    ]);

    await service.confirmItems(
      'location-1',
      'order-1',
      {
        itemIds: ['item-1'],
        expectedTotal: '15.00',
        idempotencyKey: 'confirm-key-2',
      },
      owner,
    );

    expect(tx.orderItem.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: { in: ['item-1'] } } }),
    );
    expect(inventory.postSale.mock.calls[0][3]).toEqual([
      expect.objectContaining({ orderItemId: 'item-1' }),
    ]);
  });

  it('returns the existing order for a repeated group confirmation idempotency key', async () => {
    const { service, tx, inventory } = setup();
    const hash = confirmItemsHash('location-1', 'order-1', ['item-1']);
    tx.orderOperation.findUnique.mockResolvedValue({
      orderId: 'order-1',
      operationType: OrderOperationType.CONFIRM_PRODUCT_ITEMS,
      requestHash: hash,
      resultRef: { paymentOperationId: 'payment-1' },
    });
    tx.order.findFirst.mockResolvedValue(
      order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED),
    );

    const result = await service.confirmItems(
      'location-1',
      'order-1',
      {
        itemIds: ['item-1'],
        expectedTotal: '15.00',
        idempotencyKey: 'confirm-key-3',
      },
      owner,
    );

    expect(result.items[0].status).toBe(OrderItemStatus.CONFIRMED);
    expect(inventory.postSale).not.toHaveBeenCalled();
    expect(tx.orderOperation.create).not.toHaveBeenCalled();
  });

  it('rejects a reused group confirmation idempotency key with different items', async () => {
    const { service, tx } = setup();
    tx.orderOperation.findUnique.mockResolvedValue({
      orderId: 'order-1',
      operationType: OrderOperationType.CONFIRM_PRODUCT_ITEMS,
      requestHash: 'different',
      resultRef: {},
    });

    const error = await service
      .confirmItems(
        'location-1',
        'order-1',
        {
          itemIds: ['item-1'],
          expectedTotal: '15.00',
          idempotencyKey: 'confirm-key-4',
        },
        owner,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_IDEMPOTENCY_CONFLICT',
    );
    expect(tx.order.findFirst).not.toHaveBeenCalled();
  });

  it('lets a foreign unique conflict inside a group confirmation through as is', async () => {
    const { service, tx } = setup();
    const conflict = Object.assign(new Error('Unique constraint failed'), {
      code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
    });
    tx.order.findFirst.mockRejectedValue(conflict);

    await expect(
      service.confirmItems(
        'location-1',
        'order-1',
        {
          itemIds: ['item-1'],
          expectedTotal: '15.00',
          idempotencyKey: 'confirm-key-7',
        },
        owner,
      ),
    ).rejects.toBe(conflict);
    expect(tx.orderOperation.create).not.toHaveBeenCalled();
  });

  it('rejects service items in group confirmation without touching stock', async () => {
    const { service, tx, inventory, events } = setup();
    const active = order(OrderStatus.ACTIVE);
    tx.order.findFirst.mockResolvedValue({
      ...active,
      items: [
        {
          ...active.items[0],
          id: 'service-item-1',
          type: OrderItemType.SERVICE,
          catalogItemId: 'service-1',
        },
      ],
    });

    const error = await service
      .confirmItems(
        'location-1',
        'order-1',
        {
          itemIds: ['service-item-1'],
          expectedTotal: '15.00',
          idempotencyKey: 'confirm-key-5',
        },
        owner,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('ORDER_ITEM_NOT_DRAFT');
    expect(inventory.postSale).not.toHaveBeenCalled();
  });

  it('does not confirm any selected products when one stock write fails', async () => {
    const { service, tx, products, inventory, events } = setup();
    const active = order(OrderStatus.ACTIVE);
    tx.order.findFirst.mockResolvedValue({
      ...active,
      items: [
        { ...active.items[0], id: 'item-1', catalogItemId: 'product-1' },
        {
          ...active.items[0],
          id: 'item-2',
          catalogItemId: 'product-2',
          productLocationId: 'product-location-2',
        },
      ],
    });
    products.resolveForSale.mockResolvedValue([product(), secondProduct()]);
    inventory.postSale.mockRejectedValue(new Error('insufficient stock'));

    await expect(
      service.confirmItems(
        'location-1',
        'order-1',
        {
          itemIds: ['item-1', 'item-2'],
          expectedTotal: '15.00',
          idempotencyKey: 'confirm-key-6',
        },
        owner,
      ),
    ).rejects.toThrow('insufficient stock');

    expect(tx.orderItem.updateMany).not.toHaveBeenCalled();
  });

  it('creates confirmed service lines when a booking is completed', async () => {
    const { service, tx } = setup();
    const activeOrder = order(OrderStatus.ACTIVE);
    const orderWithoutItems = {
      ...activeOrder,
      bookingId: 'booking-1',
      items: [],
    };
    const orderWithService = {
      ...activeOrder,
      bookingId: 'booking-1',
      items: [
        {
          ...activeOrder.items[0],
          id: 'service-item-1',
          type: OrderItemType.SERVICE,
          bookingItemId: 'booking-item-1',
          status: OrderItemStatus.CONFIRMED,
          catalogItemId: 'service-1',
          productLocationId: null,
          title: 'Haircut',
          sellerStaffId: 'staff-1',
          sellerName: 'Anna',
        },
      ],
    };
    tx.order.findUnique.mockResolvedValueOnce(orderWithoutItems);
    tx.order.findFirst.mockResolvedValueOnce(orderWithService);
    tx.order.update.mockResolvedValue(orderWithService);

    const result = await inTransaction(tx, () =>
      service.syncForBooking(
        completed({
          id: 'booking-1',
          locationId: 'location-1',
          clientId: 'client-1',
          clientFirstName: 'Ann',
          clientLastName: 'Client',
          clientPhone: '+79000000000',
          endAt: new Date('2026-10-01T11:00:00.000Z'),
          items: [
            {
              id: 'booking-item-1',
              serviceId: 'service-1',
              serviceTitle: 'Haircut',
              basePrice: new Prisma.Decimal(50),
              staffPrice: new Prisma.Decimal(50),
              listPrice: new Prisma.Decimal(50),
              discountTotal: new Prisma.Decimal(0),
              chargedPrice: new Prisma.Decimal(50),
              customPrice: null,
              staffId: 'staff-1',
              staffName: 'Anna',
              endAt: new Date('2026-10-01T11:00:00.000Z'),
            },
          ],
        } as never),
        owner,
      ),
    );

    expect(tx.order.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          location: { deletedAt: null, brand: { deletedAt: null } },
          bookingId: 'booking-1',
        },
      }),
    );
    expect(tx.order.upsert).not.toHaveBeenCalled();
    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'order-1' },
        data: expect.objectContaining({
          clientId: 'client-1',
          occurredAt: new Date('2026-10-01T11:00:00.000Z'),
        }),
      }),
    );
    expect(tx.orderItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId: 'order-1',
          type: OrderItemType.SERVICE,
          bookingItemId: 'booking-item-1',
          status: OrderItemStatus.CONFIRMED,
        }),
      }),
    );
    expect(tx.order.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          totalAmount: expect.objectContaining({}),
        }),
      }),
    );
    expect(result).toEqual([]);
  });

  it('rejects syncing completed booking services into a voided order', async () => {
    const { service, tx } = setup();
    tx.order.findUnique.mockResolvedValue({
      ...order(OrderStatus.VOIDED),
      bookingId: 'booking-1',
      items: [],
    });

    const error = await inTransaction(tx, () =>
      service.syncForBooking(completed(bookingWithService('1500.00')), owner),
    ).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe('ORDER_NOT_ACTIVE');
    expect(tx.order.update).not.toHaveBeenCalled();
    expect(tx.orderItem.create).not.toHaveBeenCalled();
  });

  it('creates a new service line instead of reviving a reversed one', async () => {
    const { service, tx } = setup();
    const activeOrder = order(OrderStatus.ACTIVE);
    const orderWithReversedService = {
      ...activeOrder,
      bookingId: 'booking-1',
      items: [
        {
          ...activeOrder.items[0],
          id: 'service-item-old',
          type: OrderItemType.SERVICE,
          bookingItemId: 'booking-item-1',
          status: OrderItemStatus.REVERSED,
          catalogItemId: 'service-1',
          productLocationId: null,
          title: 'Haircut',
          sellerStaffId: 'staff-1',
          sellerName: 'Anna',
        },
      ],
    };
    const orderWithNewService = {
      ...activeOrder,
      bookingId: 'booking-1',
      items: [
        ...orderWithReversedService.items,
        {
          ...orderWithReversedService.items[0],
          id: 'service-item-new',
          status: OrderItemStatus.CONFIRMED,
        },
      ],
    };
    tx.order.findUnique.mockResolvedValueOnce(orderWithReversedService);
    tx.order.findFirst.mockResolvedValueOnce(orderWithNewService);
    tx.order.update.mockResolvedValue(orderWithNewService);

    await inTransaction(tx, () =>
      service.syncForBooking(
        completed({
          id: 'booking-1',
          locationId: 'location-1',
          clientId: 'client-1',
          clientFirstName: 'Ann',
          clientLastName: 'Client',
          clientPhone: '+79000000000',
          endAt: new Date('2026-10-01T11:00:00.000Z'),
          items: [
            {
              id: 'booking-item-1',
              serviceId: 'service-1',
              serviceTitle: 'Haircut',
              basePrice: new Prisma.Decimal(50),
              staffPrice: new Prisma.Decimal(50),
              listPrice: new Prisma.Decimal(50),
              discountTotal: new Prisma.Decimal(0),
              chargedPrice: new Prisma.Decimal(50),
              customPrice: null,
              staffId: 'staff-1',
              staffName: 'Anna',
              endAt: new Date('2026-10-01T11:00:00.000Z'),
            },
          ],
        } as never),
        owner,
      ),
    );

    expect(tx.orderItem.update).not.toHaveBeenCalled();
    expect(tx.orderItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId: 'order-1',
          bookingItemId: 'booking-item-1',
          status: OrderItemStatus.CONFIRMED,
        }),
      }),
    );
  });

  it('adds multiple draft products to a booking order without treating service custom prices as product edits', async () => {
    const { service, tx, products, staff, events } = setup();
    const now = new Date('2026-10-01T10:00:00.000Z');
    const existingOrder = {
      ...order(OrderStatus.ACTIVE),
      bookingId: 'booking-1',
      items: [
        {
          ...order(OrderStatus.ACTIVE).items[0],
          id: 'service-item-1',
          type: OrderItemType.SERVICE,
          bookingItemId: 'booking-item-1',
          status: OrderItemStatus.CONFIRMED,
          catalogItemId: 'service-1',
          productLocationId: null,
          title: 'Haircut',
          customUnitPrice: new Prisma.Decimal(40),
        },
      ],
    };
    const refreshedOrder = {
      ...existingOrder,
      items: [
        ...existingOrder.items,
        {
          ...order(OrderStatus.ACTIVE).items[0],
          id: 'product-item-1',
          catalogItemId: 'product-1',
          customUnitPrice: null,
          lineTotal: new Prisma.Decimal(20),
        },
        {
          ...order(OrderStatus.ACTIVE).items[0],
          id: 'product-item-2',
          catalogItemId: 'product-2',
          customUnitPrice: null,
          lineTotal: new Prisma.Decimal(30),
        },
      ],
    };
    tx.order.findUnique.mockResolvedValue(existingOrder);
    tx.order.findFirst
      .mockResolvedValueOnce(existingOrder)
      .mockResolvedValueOnce(refreshedOrder);
    tx.order.update.mockResolvedValue(refreshedOrder);
    products.resolveForSale.mockResolvedValue([product(), secondProduct()]);
    staff.resolveForProductSale.mockResolvedValue([]);

    const added = await inTransaction(tx, () =>
      service.addDraftProductsToBookingOrder(
        {
          id: 'booking-1',
          locationId: 'location-1',
          clientId: 'client-1',
          clientFirstName: 'Ann',
          clientLastName: 'Client',
          clientPhone: '+79000000000',
          endAt: now,
          items: [],
        } as never,
        [
          { productId: 'product-1', quantity: '1.000' },
          { productId: 'product-2', quantity: '1.000' },
        ],
        employee,
        true,
      ),
    );
    expect(events.publish).not.toHaveBeenCalled();
    await inTransaction(tx, () =>
      service.publishDraftProductsAdded(added, employee),
    );

    expect(tx.orderItem.createMany).toHaveBeenCalledWith({
      data: [
        expect.objectContaining({
          orderId: 'order-1',
          type: OrderItemType.PRODUCT,
          catalogItemId: 'product-1',
        }),
        expect.objectContaining({
          orderId: 'order-1',
          type: OrderItemType.PRODUCT,
          catalogItemId: 'product-2',
        }),
      ],
    });
    expect(tx.$queryRaw).toHaveBeenCalled();
    expect(events.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        brandId: 'brand-1',
        locationId: 'location-1',
        audit: expect.objectContaining({
          entityType: 'ORDER',
          entityId: 'order-1',
          eventType: 'ORDER_UPDATED',
          actionType: 'MODIFY',
          payload: expect.objectContaining({
            itemChanges: expect.objectContaining({
              added: [
                expect.objectContaining({ productId: 'product-1' }),
                expect.objectContaining({ productId: 'product-2' }),
              ],
              removed: [],
              changed: [],
            }),
          }),
        }),
      }),
    );
  });

  it('rejects fractional quantities when adding piece products to a booking order', async () => {
    const { service, tx, products } = setup();
    const now = new Date('2026-10-01T10:00:00.000Z');
    const existingOrder = {
      ...order(OrderStatus.ACTIVE),
      bookingId: 'booking-1',
      items: [],
    };
    tx.order.findUnique.mockResolvedValue(existingOrder);
    tx.order.findFirst.mockResolvedValue(existingOrder);
    products.resolveForSale.mockResolvedValue([product()]);

    const error = await inTransaction(tx, () =>
      service.addDraftProductsToBookingOrder(
        {
          id: 'booking-1',
          locationId: 'location-1',
          clientId: 'client-1',
          clientFirstName: 'Ann',
          clientLastName: 'Client',
          clientPhone: '+79000000000',
          endAt: now,
          items: [],
        } as never,
        [{ productId: 'product-1', quantity: '0.500' }],
        owner,
        true,
      ),
    ).then(
      () => null,
      (caught: unknown) => caught,
    );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_QUANTITY_MUST_BE_WHOLE',
    );
    expect(tx.orderItem.createMany).not.toHaveBeenCalled();
    expect(tx.orderItem.update).not.toHaveBeenCalled();
  });

  it('merges a repeated product into an existing booking draft item', async () => {
    const { service, tx, products, events } = setup();
    const now = new Date('2026-10-01T10:00:00.000Z');
    const existingOrder = {
      ...order(OrderStatus.ACTIVE),
      bookingId: 'booking-1',
      items: [
        {
          ...order(OrderStatus.ACTIVE).items[0],
          id: 'draft-product-1',
          status: OrderItemStatus.DRAFT,
          catalogItemId: 'product-1',
          quantity: new Prisma.Decimal(1),
          customUnitPrice: null,
          unitPrice: new Prisma.Decimal(20),
          lineSubtotal: new Prisma.Decimal(20),
          lineTotal: new Prisma.Decimal(20),
        },
      ],
    };
    const refreshedOrder = {
      ...existingOrder,
      items: [
        {
          ...existingOrder.items[0],
          quantity: new Prisma.Decimal(2),
          lineSubtotal: new Prisma.Decimal(40),
          lineTotal: new Prisma.Decimal(40),
        },
      ],
    };
    tx.order.findUnique.mockResolvedValue(existingOrder);
    tx.order.findFirst
      .mockResolvedValueOnce(existingOrder)
      .mockResolvedValueOnce(refreshedOrder);
    tx.order.update.mockResolvedValue(refreshedOrder);
    products.resolveForSale.mockResolvedValue([product()]);

    const added = await inTransaction(tx, () =>
      service.addDraftProductsToBookingOrder(
        {
          id: 'booking-1',
          locationId: 'location-1',
          clientId: 'client-1',
          clientFirstName: 'Ann',
          clientLastName: 'Client',
          clientPhone: '+79000000000',
          endAt: now,
          items: [],
        } as never,
        [{ productId: 'product-1', quantity: '1.000' }],
        owner,
        true,
      ),
    );
    expect(events.publish).not.toHaveBeenCalled();
    await inTransaction(tx, () =>
      service.publishDraftProductsAdded(added, employee),
    );

    expect(tx.orderItem.update).toHaveBeenCalledWith({
      where: { id: 'draft-product-1' },
      data: expect.objectContaining({
        catalogItemId: 'product-1',
        quantity: '2.000',
      }),
    });
    expect(tx.orderItem.createMany).not.toHaveBeenCalled();
    expect(events.publish).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        audit: expect.objectContaining({
          eventType: 'ORDER_UPDATED',
          payload: expect.objectContaining({
            itemChanges: expect.objectContaining({
              added: [],
              changed: [
                expect.objectContaining({
                  orderItemId: 'draft-product-1',
                }),
              ],
            }),
          }),
        }),
      }),
    );
  });

  it('versions service lines when a completed booking price or seller changes', async () => {
    const { service, tx } = setup();
    const activeOrder = order(OrderStatus.ACTIVE);
    const orderWithStaleService = {
      ...activeOrder,
      bookingId: 'booking-1',
      items: [
        {
          ...activeOrder.items[0],
          id: 'service-item-old',
          type: OrderItemType.SERVICE,
          bookingItemId: 'booking-item-1',
          status: OrderItemStatus.CONFIRMED,
          catalogItemId: 'service-1',
          productLocationId: null,
          title: 'Haircut',
          baseUnitPrice: new Prisma.Decimal(50),
          listUnitPrice: new Prisma.Decimal(50),
          customUnitPrice: null,
          unitPrice: new Prisma.Decimal(50),
          lineSubtotal: new Prisma.Decimal(50),
          lineTotal: new Prisma.Decimal(50),
          sellerStaffId: 'staff-1',
          sellerName: 'Anna',
          occurredAt: new Date('2026-10-01T11:00:00.000Z'),
        },
      ],
    };
    const orderWithVersionedService = {
      ...activeOrder,
      bookingId: 'booking-1',
      items: [
        {
          ...orderWithStaleService.items[0],
          status: OrderItemStatus.REVERSED,
        },
        {
          ...orderWithStaleService.items[0],
          id: 'service-item-new',
          customUnitPrice: new Prisma.Decimal(40),
          unitPrice: new Prisma.Decimal(40),
          lineSubtotal: new Prisma.Decimal(40),
          lineTotal: new Prisma.Decimal(40),
          sellerStaffId: 'staff-2',
          sellerName: 'Boris',
        },
      ],
    };
    tx.order.findUnique.mockResolvedValueOnce(orderWithStaleService);
    tx.order.findFirst.mockResolvedValueOnce(orderWithVersionedService);
    tx.order.update.mockResolvedValue(orderWithVersionedService);

    await inTransaction(tx, () =>
      service.syncForBooking(
        completed({
          id: 'booking-1',
          locationId: 'location-1',
          clientId: 'client-1',
          clientFirstName: 'Ann',
          clientLastName: 'Client',
          clientPhone: '+79000000000',
          endAt: new Date('2026-10-01T11:00:00.000Z'),
          items: [
            {
              id: 'booking-item-1',
              serviceId: 'service-1',
              serviceTitle: 'Haircut',
              basePrice: new Prisma.Decimal(50),
              staffPrice: new Prisma.Decimal(50),
              listPrice: new Prisma.Decimal(50),
              discountTotal: new Prisma.Decimal(0),
              chargedPrice: new Prisma.Decimal(50),
              customPrice: new Prisma.Decimal(40),
              staffId: 'staff-2',
              staffName: 'Boris',
              endAt: new Date('2026-10-01T11:00:00.000Z'),
            },
          ],
        } as never),
        owner,
      ),
    );

    expect(tx.orderItem.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['service-item-old'] } },
      data: { status: OrderItemStatus.REVERSED },
    });
    expect(tx.orderItem.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          orderId: 'order-1',
          bookingItemId: 'booking-item-1',
          customUnitPrice: expect.objectContaining({}),
          sellerStaffId: 'staff-2',
          sellerName: 'Boris',
        }),
      }),
    );
    const created = tx.orderItem.create.mock.calls[0][0].data;
    expect(created.lineTotal.toFixed(2)).toBe('40.00');
  });

  it('keeps one confirmed service sale across repeated completion cycles', async () => {
    const { service, tx } = setup();
    const state = attachStatefulBookingOrder(tx);
    // 1400 base, +100 staff, +100 surcharge = 1600 list, -100 promotion = 1500 charged.
    state.bookingLayers = [
      bookingLayer(0, PriceAdjustmentKind.STAFF, '100.00', 'Цена мастера'),
      bookingLayer(1, PriceAdjustmentKind.SURCHARGE, '100.00', 'Вечер'),
      bookingLayer(2, PriceAdjustmentKind.PROMOTION, '-100.00', 'Скидка'),
    ];
    const booking = () =>
      bookingWithItem({
        basePrice: new Prisma.Decimal('1400.00'),
        staffPrice: new Prisma.Decimal('1500.00'),
        listPrice: new Prisma.Decimal('1600.00'),
        discountTotal: new Prisma.Decimal('100.00'),
        chargedPrice: new Prisma.Decimal('1500.00'),
      });

    await inTransaction(tx, () =>
      service.syncForBooking(completed(booking()), owner),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(reopened(booking()), owner),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(completed(booking()), owner),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(reopened(booking()), owner),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(completed(booking()), owner),
    );
    // A repeated sync after the cycles finds the line with its stored layers.
    await inTransaction(tx, () =>
      service.syncForBooking(completed(booking()), owner),
    );

    const confirmed = state.order.items.filter(
      (item) => item.status === OrderItemStatus.CONFIRMED,
    );
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0].baseUnitPrice.toFixed(2)).toBe('1400.00');
    expect(confirmed[0].listUnitPrice.toFixed(2)).toBe('1600.00');
    expect(confirmed[0].discountTotal.toFixed(2)).toBe('100.00');
    expect(confirmed[0].lineTotal.toFixed(2)).toBe('1500.00');
    expect(state.order.discountTotal.toFixed(2)).toBe('100.00');
    expect(state.order.totalAmount.toFixed(2)).toBe('1500.00');
    expect(tx.orderItem.create).toHaveBeenCalledTimes(3);
    // Every version carries its own copy of the layers.
    expect(state.lineLayers).toHaveLength(9);
    expect(
      state.lineLayers
        .filter((row) => row.orderItemId === confirmed[0].id)
        .map(({ id: _id, orderItemId: _line, ...layer }) => layer),
    ).toEqual(state.bookingLayers.map(lineLayer));
  });

  it('keeps only the latest confirmed service sale after price changes', async () => {
    const { service, tx } = setup();
    const state = attachStatefulBookingOrder(tx);

    await inTransaction(tx, () =>
      service.syncForBooking(completed(bookingWithService('1500.00')), owner),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(completed(bookingWithService('1200.00')), owner),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(completed(bookingWithService('1800.00')), owner),
    );

    const confirmed = state.order.items.filter(
      (item) => item.status === OrderItemStatus.CONFIRMED,
    );
    const reversed = state.order.items.filter(
      (item) => item.status === OrderItemStatus.REVERSED,
    );
    expect(confirmed).toHaveLength(1);
    expect(reversed).toHaveLength(2);
    expect(confirmed[0].lineTotal.toFixed(2)).toBe('1800.00');
    expect(state.order.totalAmount.toFixed(2)).toBe('1800.00');
  });

  it('keeps the latest seller on the confirmed service sale', async () => {
    const { service, tx } = setup();
    const state = attachStatefulBookingOrder(tx);

    await inTransaction(tx, () =>
      service.syncForBooking(
        completed(bookingWithService('1500.00', 'staff-a', 'Anna')),
        owner,
      ),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(
        completed(bookingWithService('1500.00', 'staff-b', 'Boris')),
        owner,
      ),
    );

    const confirmed = state.order.items.filter(
      (item) => item.status === OrderItemStatus.CONFIRMED,
    );
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0].sellerStaffId).toBe('staff-b');
    expect(confirmed[0].sellerName).toBe('Boris');
  });

  it('does not create extra service versions when sync is repeated unchanged', async () => {
    const { service, tx } = setup();
    const state = attachStatefulBookingOrder(tx);

    await inTransaction(tx, () =>
      service.syncForBooking(completed(bookingWithService('1500.00')), owner),
    );
    await inTransaction(tx, () =>
      service.syncForBooking(completed(bookingWithService('1500.00')), owner),
    );

    const confirmed = state.order.items.filter(
      (item) => item.status === OrderItemStatus.CONFIRMED,
    );
    expect(confirmed).toHaveLength(1);
    expect(tx.orderItem.create).toHaveBeenCalledTimes(1);
    expect(tx.orderItem.updateMany).not.toHaveBeenCalled();
  });

  describe('booking service price layers', () => {
    const surcharge = bookingLayer(
      0,
      PriceAdjustmentKind.SURCHARGE,
      '10.00',
      'Вечер',
    );
    const promotion = bookingLayer(
      1,
      PriceAdjustmentKind.PROMOTION,
      '-10.00',
      'Скидка 10',
    );
    // 50 base, +10 surcharge = 60 list, -10 promotion = 50 charged.
    const discounted = {
      basePrice: new Prisma.Decimal('50.00'),
      staffPrice: new Prisma.Decimal('50.00'),
      listPrice: new Prisma.Decimal('60.00'),
      discountTotal: new Prisma.Decimal('10.00'),
      chargedPrice: new Prisma.Decimal('50.00'),
    };

    it('copies the list price, the discount and all layers to the order line', async () => {
      const { service, tx } = setup();
      const state = attachStatefulBookingOrder(tx);
      state.bookingLayers = [surcharge, promotion];

      await inTransaction(tx, () =>
        service.syncForBooking(completed(bookingWithItem(discounted)), owner),
      );

      const created = tx.orderItem.create.mock.calls[0][0].data;
      expect(created.baseUnitPrice.toFixed(2)).toBe('50.00');
      expect(created.listUnitPrice.toFixed(2)).toBe('60.00');
      expect(created.customUnitPrice).toBeNull();
      expect(created.unitPrice.toFixed(2)).toBe('60.00');
      expect(created.lineSubtotal.toFixed(2)).toBe('60.00');
      expect(created.discountTotal.toFixed(2)).toBe('10.00');
      expect(created.lineTotal.toFixed(2)).toBe('50.00');
      expect(created.priceAdjustments).toEqual({
        create: [lineLayer(surcharge, 0), lineLayer(promotion, 1)],
      });
      expect(state.order.listTotalAmount.toFixed(2)).toBe('60.00');
      expect(state.order.subtotalAmount.toFixed(2)).toBe('60.00');
      expect(state.order.discountTotal.toFixed(2)).toBe('10.00');
      expect(state.order.totalAmount.toFixed(2)).toBe('50.00');
    });

    it('drops the discount and its layer when the booking item has a custom price', async () => {
      const { service, tx } = setup();
      const state = attachStatefulBookingOrder(tx);
      state.bookingLayers = [surcharge, promotion];

      await inTransaction(tx, () =>
        service.syncForBooking(
          completed(
            bookingWithItem({
              ...discounted,
              customPrice: new Prisma.Decimal('45.00'),
            }),
          ),
          owner,
        ),
      );

      const created = tx.orderItem.create.mock.calls[0][0].data;
      expect(created.baseUnitPrice.toFixed(2)).toBe('50.00');
      expect(created.listUnitPrice.toFixed(2)).toBe('60.00');
      expect(created.customUnitPrice.toFixed(2)).toBe('45.00');
      expect(created.unitPrice.toFixed(2)).toBe('45.00');
      expect(created.lineSubtotal.toFixed(2)).toBe('45.00');
      expect(created.discountTotal.toFixed(2)).toBe('0.00');
      expect(created.lineTotal.toFixed(2)).toBe('45.00');
      expect(created.priceAdjustments).toEqual({
        create: [lineLayer(surcharge, 0)],
      });
      expect(state.order.totalAmount.toFixed(2)).toBe('45.00');
    });

    it('keeps a legacy service line without layers when the booking item has none', async () => {
      const { service, tx } = setup();
      const state = attachStatefulBookingOrder(tx);
      const legacy = {
        ...order(OrderStatus.ACTIVE).items[0],
        id: 'service-item-legacy',
        type: OrderItemType.SERVICE,
        bookingItemId: 'booking-item-1',
        status: OrderItemStatus.CONFIRMED,
        catalogItemId: 'service-1',
        productLocationId: null,
        title: 'Haircut',
        sku: null,
        unit: null,
        // The migration sets the base price of an old line to its list price.
        baseUnitPrice: new Prisma.Decimal('1500.00'),
        listUnitPrice: new Prisma.Decimal('1500.00'),
        customUnitPrice: null,
        unitPrice: new Prisma.Decimal('1500.00'),
        lineSubtotal: new Prisma.Decimal('1500.00'),
        discountTotal: new Prisma.Decimal('0.00'),
        lineTotal: new Prisma.Decimal('1500.00'),
        sellerStaffId: 'staff-1',
        sellerName: 'Anna',
        occurredAt: new Date('2026-10-01T11:00:00.000Z'),
      };
      state.order.items.push(legacy);

      await inTransaction(tx, () =>
        service.syncForBooking(completed(bookingWithItem()), owner),
      );

      expect(tx.orderItem.create).not.toHaveBeenCalled();
      expect(tx.orderItem.updateMany).not.toHaveBeenCalled();
      expect(state.order.items).toEqual([legacy]);
      expect(tx.orderItemPriceAdjustment.findMany).toHaveBeenCalledWith({
        where: { orderItemId: { in: ['service-item-legacy'] } },
        orderBy: [{ orderItemId: 'asc' }, { sortOrder: 'asc' }],
      });
    });

    it('versions the service line when only its layers change', async () => {
      const { service, tx } = setup();
      const state = attachStatefulBookingOrder(tx);
      const level = bookingLayer(
        0,
        PriceAdjustmentKind.LEVEL,
        '200.00',
        'Топ-мастер',
      );
      const personal = bookingLayer(
        0,
        PriceAdjustmentKind.STAFF,
        '200.00',
        'Цена мастера',
      );
      // Same prices both times: 1300 base, +200 staff = 1500.
      const booking = () =>
        bookingWithItem({
          basePrice: new Prisma.Decimal('1300.00'),
          staffPrice: new Prisma.Decimal('1500.00'),
        });
      state.bookingLayers = [level];
      await inTransaction(tx, () =>
        service.syncForBooking(completed(booking()), owner),
      );

      state.bookingLayers = [personal];
      await inTransaction(tx, () =>
        service.syncForBooking(completed(booking()), owner),
      );

      expect(tx.orderItem.updateMany).toHaveBeenCalledWith({
        where: { id: { in: ['service-item-1'] } },
        data: { status: OrderItemStatus.REVERSED },
      });
      expect(tx.orderItem.create).toHaveBeenCalledTimes(2);
      expect(
        tx.orderItem.create.mock.calls[1][0].data.priceAdjustments,
      ).toEqual({ create: [lineLayer(personal, 0)] });
      expect(state.order.items.map((item) => [item.id, item.status])).toEqual([
        ['service-item-1', OrderItemStatus.REVERSED],
        ['service-item-2', OrderItemStatus.CONFIRMED],
      ]);
      expect(state.order.totalAmount.toFixed(2)).toBe('1500.00');
    });
  });

  it('restores the remaining cost snapshot on the final partial return', async () => {
    const { service, tx } = setup();
    const confirmed = {
      ...order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED),
      items: [
        {
          ...order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED).items[0],
          quantity: new Prisma.Decimal(3),
          unitCostSnapshot: new Prisma.Decimal('3.33333333'),
          lineCostSnapshot: new Prisma.Decimal(10),
          returnItems: [
            {
              quantity: new Prisma.Decimal(2),
              listUnitPrice: new Prisma.Decimal(20),
              customUnitPrice: new Prisma.Decimal(15),
              unitPrice: new Prisma.Decimal(15),
              lineSubtotal: new Prisma.Decimal(30),
              discountTotal: new Prisma.Decimal(0),
              lineTotal: new Prisma.Decimal(30),
              lineCostSnapshot: new Prisma.Decimal('6.67'),
              return: { status: 'POSTED' },
            },
          ],
        },
      ],
    };
    tx.order.findFirst.mockResolvedValue(confirmed);
    tx.orderReturn.create.mockResolvedValue({ id: 'return-1', items: [] });
    tx.order.update.mockResolvedValue(confirmed);
    await service.createReturn(
      'location-1',
      'order-1',
      {
        idempotencyKey: 'last-partial-return',
        reason: 'Return remaining unit',
        items: [{ orderItemId: 'item-1', quantity: '1.000' }],
      },
      owner,
    );
    expect(
      tx.orderReturn.create.mock.calls[0][0].data.items.create[0].lineCostSnapshot.toFixed(
        2,
      ),
    ).toBe('3.33');
  });

  it('creates a partial product return with explicit quantity', async () => {
    const { service, tx, inventory, events, payments } = setup();
    const confirmed = {
      ...order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED),
      items: [
        {
          ...order(OrderStatus.ACTIVE).items[0],
          status: OrderItemStatus.CONFIRMED,
          quantity: new Prisma.Decimal(5),
          listUnitPrice: new Prisma.Decimal(10),
          customUnitPrice: null,
          unitPrice: new Prisma.Decimal(10),
          lineSubtotal: new Prisma.Decimal(50),
          lineTotal: new Prisma.Decimal(50),
          unitCostSnapshot: new Prisma.Decimal(3),
          lineCostSnapshot: new Prisma.Decimal(15),
          sellerStaffId: 'staff-1',
          sellerName: 'Seller',
          returnItems: [],
          priceAdjustments: [],
          discountChoice: null,
          discountChoiceRuleId: null,
        },
      ],
    };
    const returnItem = {
      id: 'return-item-1',
      returnId: 'return-1',
      orderItemId: 'item-1',
      productLocationId: 'product-location-1',
      productId: 'product-1',
      categoryId: null,
      title: 'Shampoo',
      sku: 'SKU-1',
      unit: ProductUnit.PIECE,
      quantity: new Prisma.Decimal(3),
      listUnitPrice: new Prisma.Decimal(10),
      customUnitPrice: null,
      unitPrice: new Prisma.Decimal(10),
      lineSubtotal: new Prisma.Decimal(30),
      discountTotal: new Prisma.Decimal(0),
      lineTotal: new Prisma.Decimal(30),
      unitCostSnapshot: new Prisma.Decimal(3),
      lineCostSnapshot: new Prisma.Decimal(9),
      sellerStaffId: 'staff-1',
      sellerName: 'Seller',
      createdAt: new Date('2026-10-01T10:05:00.000Z'),
      return: { status: 'POSTED' },
    };
    const withReturn = {
      ...confirmed,
      items: [{ ...confirmed.items[0], returnItems: [returnItem] }],
    };
    const updated = {
      ...withReturn,
      totalAmount: new Prisma.Decimal(20),
      subtotalAmount: new Prisma.Decimal(20),
      listTotalAmount: new Prisma.Decimal(20),
    };
    tx.order.findFirst
      .mockResolvedValueOnce({ bookingId: null })
      .mockResolvedValueOnce(confirmed)
      .mockResolvedValueOnce(withReturn);
    tx.orderReturn.create.mockResolvedValue({
      id: 'return-1',
      occurredAt: new Date('2026-10-01T10:05:00.000Z'),
      reason: 'customer returned part',
      items: [returnItem],
    });
    tx.order.update.mockResolvedValue(updated);

    const result = await service.createReturn(
      'location-1',
      'order-1',
      {
        idempotencyKey: 'return-key-1',
        reason: 'customer returned part',
        occurredAt: '2026-10-01T10:05:00.000Z',
        items: [{ orderItemId: 'item-1', quantity: '3.000' }],
      },
      owner,
    );

    const createData = tx.orderReturn.create.mock.calls[0][0].data;
    expect(createData.items.create[0].quantity.toFixed(3)).toBe('3.000');
    expect(createData.items.create[0].lineTotal.toFixed(2)).toBe('30.00');
    expect(createData.items.create[0].lineCostSnapshot.toFixed(2)).toBe('9.00');
    expect(inventory.reverse).toHaveBeenCalledWith(
      'order-1',
      [
        {
          orderItemId: 'item-1',
          quantity: expect.objectContaining({}),
          orderReturnItemId: 'return-item-1',
        },
      ],
      new Date('2026-10-01T10:05:00.000Z'),
    );
    expect(events.publish).toHaveBeenCalledWith(
      OrderItemsReturned,
      expect.objectContaining({
        data: { orderId: 'order-1', clientId: null, payrollNote: null },
      }),
    );
    expect(result.totalAmount.toFixed(2)).toBe('20.00');
    // Nothing is marked: the whole return goes back unmarked, the journal is not touched.
    expect(payments.refundMarked).not.toHaveBeenCalled();
  });

  it('rejects a product return quantity above the remaining quantity', async () => {
    const { service, tx, inventory, events } = setup();
    const confirmed = order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED);
    tx.order.findFirst.mockResolvedValue(confirmed);

    const error = await service
      .createReturn(
        'location-1',
        'order-1',
        {
          idempotencyKey: 'return-key-1',
          reason: 'too many',
          items: [{ orderItemId: 'item-1', quantity: '2.000' }],
        },
        owner,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_RETURN_QUANTITY_EXCEEDS_REMAINING',
    );
    expect(tx.orderReturn.create).not.toHaveBeenCalled();
    expect(inventory.reverse).not.toHaveBeenCalled();
  });

  it('rejects a fractional product return for piece items', async () => {
    const { service, tx, inventory, events } = setup();
    const confirmed = order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED);
    tx.order.findFirst.mockResolvedValue(confirmed);

    const error = await service
      .createReturn(
        'location-1',
        'order-1',
        {
          idempotencyKey: 'return-key-1',
          reason: 'half piece',
          items: [{ orderItemId: 'item-1', quantity: '0.500' }],
        },
        owner,
      )
      .then(
        () => null,
        (caught: unknown) => caught,
      );

    expect(error).toBeInstanceOf(AppException);
    expect((error as AppException).errorCode).toBe(
      'ORDER_QUANTITY_MUST_BE_WHOLE',
    );
    expect(tx.orderReturn.create).not.toHaveBeenCalled();
    expect(inventory.reverse).not.toHaveBeenCalled();
  });

  it('returns the existing order on an idempotent return retry', async () => {
    const { service, tx, inventory, events } = setup();
    const dto = {
      idempotencyKey: 'return-key-1',
      reason: 'customer returned part',
      occurredAt: '2026-10-01T10:05:00.000Z',
      items: [{ orderItemId: 'item-1', quantity: '1.000' }],
    };
    const confirmed = order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED);
    const existing = {
      ...confirmed,
      totalAmount: new Prisma.Decimal(0),
      items: [
        {
          ...confirmed.items[0],
          returnItems: [
            {
              quantity: new Prisma.Decimal(1),
              return: { status: 'POSTED' },
            },
          ],
        },
      ],
    };
    const requestHash = createHash('sha256')
      .update(
        JSON.stringify({
          orderId: 'order-1',
          reason: dto.reason,
          occurredAt: dto.occurredAt,
          items: dto.items,
        }),
      )
      .digest('hex');
    tx.orderOperation.findUnique.mockResolvedValue({
      orderId: 'order-1',
      operationType: OrderOperationType.RETURN,
      requestHash,
      resultRef: { orderReturnId: 'return-1', paymentOperationId: null },
    });
    tx.order.findFirst.mockResolvedValueOnce(existing);

    const result = await service.createReturn(
      'location-1',
      'order-1',
      dto,
      owner,
    );

    expect(result).toBe(existing);
    expect(tx.orderReturn.create).not.toHaveBeenCalled();
    expect(inventory.reverse).not.toHaveBeenCalled();
    expect(events.publish).not.toHaveBeenCalled();
  });

  it('lets a foreign unique conflict inside a return through as is', async () => {
    const { service, tx } = setup();
    const confirmed = order(OrderStatus.ACTIVE, OrderItemStatus.CONFIRMED);
    tx.order.findFirst
      .mockResolvedValueOnce({ bookingId: null })
      .mockResolvedValueOnce(confirmed);
    const conflict = Object.assign(new Error('Unique constraint failed'), {
      code: PrismaErrorCode.UNIQUE_CONSTRAINT_VIOLATION,
      meta: { target: ['locationId', 'idempotencyKey'] },
    });
    tx.orderReturn.create.mockRejectedValue(conflict);

    await expect(
      service.createReturn(
        'location-1',
        'order-1',
        {
          idempotencyKey: 'return-key-2',
          reason: 'customer returned part',
          items: [{ orderItemId: 'item-1', quantity: '1.000' }],
        },
        owner,
      ),
    ).rejects.toBe(conflict);
    expect(tx.orderOperation.create).not.toHaveBeenCalled();
  });

  it('counts orders by status for the same search filters', async () => {
    const { db, service } = setup();
    db.order.groupBy.mockResolvedValue([
      { status: OrderStatus.ACTIVE, _count: { _all: 3 } },
    ]);

    const counts = await service.getStatusCounts('location-1', {
      search: ' sham ',
      clientId: 'client-1',
      from: '2026-10-01T00:00:00.000Z',
      to: '2026-10-02T00:00:00.000Z',
    });

    expect(db.order.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: {
        location: { deletedAt: null, brand: { deletedAt: null } },
        locationId: 'location-1',
        id: undefined,
        status: undefined,
        clientId: 'client-1',
        bookingId: undefined,
        occurredAt: {
          gte: new Date('2026-10-01T00:00:00.000Z'),
          lte: new Date('2026-10-02T00:00:00.000Z'),
        },
        OR: [
          { clientName: { contains: 'sham', mode: 'insensitive' } },
          { clientPhone: { contains: 'sham' } },
          {
            items: {
              some: { title: { contains: 'sham', mode: 'insensitive' } },
            },
          },
          {
            items: { some: { sku: { contains: 'sham', mode: 'insensitive' } } },
          },
        ],
      },
      _count: { _all: true },
    });
    expect(counts).toEqual([
      { status: OrderStatus.ACTIVE, count: 3 },
      { status: OrderStatus.VOIDED, count: 0 },
    ]);
  });

  it('matches a client full name in any word order', async () => {
    const { db, service } = setup();
    db.order.groupBy.mockResolvedValue([]);

    await service.getStatusCounts('location-1', {
      search: '  Ковалева   Мария  ',
    });

    expect(db.order.groupBy.mock.calls[0][0].where.OR.at(-1)).toEqual({
      AND: [
        { clientName: { contains: 'Ковалева', mode: 'insensitive' } },
        { clientName: { contains: 'Мария', mode: 'insensitive' } },
      ],
    });
  });

  it('filters orders by sale id', async () => {
    const { db, service } = setup();
    db.order.groupBy.mockResolvedValue([]);
    const orderId = 'eb516132-b50b-449d-9e6e-0ab0801cd714';

    await service.getStatusCounts('location-1', { orderId });

    expect(db.order.groupBy).toHaveBeenCalledWith({
      by: ['status'],
      where: {
        location: { deletedAt: null, brand: { deletedAt: null } },
        locationId: 'location-1',
        id: orderId,
        status: undefined,
        clientId: undefined,
        bookingId: undefined,
        occurredAt: undefined,
      },
      _count: { _all: true },
    });
  });
});
