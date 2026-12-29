import {
  InventoryDocumentStatus,
  InventoryDocumentType,
  InventoryMovementType,
  Prisma,
  ProductUnit,
} from '@prisma/client';
import { testDb } from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { RecordingPublisher } from '../../domain-events/testing/recording-publisher.js';
import { InventoryDocumentItemCalculator } from '../calculators/inventory-document-item.calculator.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import {
  InventoryDocumentCreated,
  InventoryDocumentPosted,
  InventoryDocumentUpdated,
  InventoryDocumentVoided,
} from '../events/inventory.events.js';
import { InventoryBalanceLockService } from './inventory-balance-lock.service.js';
import { InventoryDocumentDraftService } from './inventory-document-draft.service.js';
import { InventoryDocumentMovementService } from './inventory-document-movement.service.js';
import { InventoryDocumentService } from './inventory-document.service.js';

const actor = { id: 'user-1', name: 'Анна', role: AuditActorRole.OWNER };
const D = (value: number | string) => new Prisma.Decimal(value);
const PAST = '2026-10-01T10:00:00.000Z';

type Stored = Record<string, any>;

/** The document service on an in-memory transaction: one balance of 5 pieces at cost 2. */
function setup(onHand = 5) {
  const events = new RecordingPublisher();
  const balance = {
    id: 'balance-1',
    productLocationId: 'pl-1',
    quantityOnHand: D(onHand),
    averageUnitCost: D(2),
    stockValue: D(onHand * 2),
    updatedAt: new Date(),
  };
  let doc: Stored = {};
  const item = (data: Stored, index: number): Stored => ({
    id: `item-${index}`,
    documentId: 'document-1',
    packagingId: null,
    packagingName: null,
    packagingFactor: null,
    packageQuantity: null,
    packageUnitCost: null,
    countedQuantity: null,
    unitCost: null,
    totalCost: null,
    createdAt: new Date(PAST),
    ...data,
  });
  const tx = {
    $queryRaw: vi.fn().mockResolvedValue([balance]),
    inventoryBalance: { upsert: vi.fn(), update: vi.fn() },
    inventoryMovement: { create: vi.fn() },
    productLocation: { findMany: vi.fn().mockResolvedValue([]) },
    inventoryDocumentItem: {
      deleteMany: vi.fn(),
      update: vi.fn(({ where, data }: Stored) => {
        const index = doc.items.findIndex((row: Stored) => row.id === where.id);
        doc.items[index] = { ...doc.items[index], ...data };
        return doc.items[index];
      }),
    },
    inventoryDocument: {
      create: vi.fn(({ data }: Stored) => {
        doc = {
          id: 'document-1',
          status: InventoryDocumentStatus.OPEN,
          destinationLocationId: null,
          postedAt: null,
          voidedAt: null,
          postedById: null,
          postedByName: null,
          voidedById: null,
          voidedByName: null,
          updatedAt: new Date(PAST),
          ...data,
          items: data.items.create.map(item),
        };
        return doc;
      }),
      update: vi.fn(({ data }: Stored) => {
        const { items, ...rest } = data;
        doc = {
          ...doc,
          ...rest,
          ...(items
            ? { items: items.create.map(item) }
            : { items: doc.items }),
        };
        return doc;
      }),
      findFirst: vi.fn(() => doc),
    },
  };
  const db = {
    $transaction: vi.fn((operation: (value: typeof tx) => unknown) =>
      operation(tx),
    ),
    inventoryBalance: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { productLocationId: 'pl-1', quantityOnHand: D(onHand) },
        ]),
    },
  };
  const products = {
    resolveForInventory: vi.fn().mockResolvedValue([
      {
        id: 'pl-1',
        productId: 'product-1',
        product: { name: 'Шампунь', sku: null, unit: ProductUnit.PIECE },
      },
    ]),
  };
  const locations = {
    findById: vi
      .fn()
      .mockResolvedValue({ id: 'location-1', brandId: 'brand-1' }),
    acquireActiveOperationLock: vi.fn().mockResolvedValue(true),
  };
  const itemCompute = new InventoryDocumentItemCalculator();
  const drafts = new InventoryDocumentDraftService(
    testDb(db),
    products as never,
    {} as never,
    {} as never,
    locations as never,
    itemCompute,
  );
  const compute = new InventoryValuationCalculator();
  const counters = { nextForLocation: vi.fn().mockResolvedValue(7) };
  const service = new InventoryDocumentService(
    testDb(db),
    products as never,
    drafts,
    locations as never,
    events.publisher,
    compute,
    new InventoryBalanceLockService(testDb(db)),
    new InventoryDocumentMovementService(compute, testDb(db)),
    { stockBefore: () => new Map(), announceDrops: vi.fn() } as never,
    counters as never,
    itemCompute,
  );
  return {
    service,
    tx,
    db,
    products,
    balance,
    events,
    counters,
    current: () => doc,
  };
}

function writeOff(quantity: string, post?: boolean) {
  return {
    type: InventoryDocumentType.WRITE_OFF,
    occurredAt: PAST,
    reason: 'Брак',
    post,
    items: [{ productId: 'product-1', quantity }],
  };
}

function adjustment(countedQuantity: string, unitCost?: string) {
  return {
    type: InventoryDocumentType.ADJUSTMENT,
    occurredAt: PAST,
    reason: 'Инвентаризация',
    items: [{ productId: 'product-1', countedQuantity, unitCost }],
  };
}

describe('InventoryDocumentService: post in one operation (W4)', () => {
  it('posts a new document at once: movements, the author and both events', async () => {
    const { service, tx, events } = setup();

    await service.createDocument('location-1', writeOff('2', true), actor);

    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        documentId: 'document-1',
        type: InventoryMovementType.WRITE_OFF,
        quantityDelta: D(-2),
      }),
    });
    expect(tx.inventoryDocument.update).toHaveBeenCalledWith({
      where: { id: 'document-1' },
      data: expect.objectContaining({
        status: InventoryDocumentStatus.POSTED,
        postedById: 'user-1',
        postedByName: 'Анна',
      }),
      include: expect.anything(),
    });
    events.expectPublished(InventoryDocumentCreated, {
      documentId: 'document-1',
      number: 7,
    });
    const posted = events.expectPublished(InventoryDocumentPosted, {
      documentId: 'document-1',
    });
    expect(posted.tx).toBe(tx);
  });

  it('only saves the document without post', async () => {
    const { service, tx, events } = setup();

    await service.createDocument('location-1', writeOff('2'), actor);

    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    expect(events.published.map((event) => event.type)).toEqual([
      InventoryDocumentCreated.type,
    ]);
  });

  it('rejects a lack of stock and publishes no posting', async () => {
    const { service, tx, events } = setup();

    await expect(
      service.createDocument('location-1', writeOff('9', true), actor),
    ).rejects.toMatchObject({ errorCode: 'INVENTORY_INSUFFICIENT_STOCK' });

    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
    expect(
      events.published.some((event) => event.type === 'inventory.document-posted'),
    ).toBe(false);
  });

  it('locks the balances before taking the number of the brand counter', async () => {
    const { service, tx, counters } = setup();

    await service.createDocument('location-1', writeOff('1', true), actor);

    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      counters.nextForLocation.mock.invocationCallOrder[0],
    );
  });

  it('saves and posts an open draft in one request', async () => {
    const { service, tx, events, current } = setup();
    const saved = await service.createDocument(
      'location-1',
      writeOff('1'),
      actor,
    );
    tx.inventoryMovement.create.mockClear();
    events.published.length = 0;

    const posted = await service.updateDocument(
      saved as never,
      writeOff('3', true),
      actor,
    );

    expect(posted.status).toBe(InventoryDocumentStatus.POSTED);
    expect(current().items[0].quantity).toEqual(D(3));
    expect(tx.inventoryMovement.create).toHaveBeenCalledOnce();
    expect(events.published.map((event) => event.type)).toEqual([
      InventoryDocumentUpdated.type,
      InventoryDocumentPosted.type,
    ]);
  });
});

describe('InventoryDocumentService: who voided (W1)', () => {
  it('writes the author of the void of a draft', async () => {
    const { service, tx, events } = setup();
    const saved = await service.createDocument(
      'location-1',
      writeOff('1'),
      actor,
    );

    await service.changeDocumentStatus(saved as never, 'VOIDED' as never, {
      ...actor,
      id: 'user-2',
      name: 'Борис',
    });

    expect(tx.inventoryDocument.update).toHaveBeenLastCalledWith({
      where: { id: 'document-1' },
      data: expect.objectContaining({
        status: InventoryDocumentStatus.VOIDED,
        voidedById: 'user-2',
        voidedByName: 'Борис',
      }),
      include: expect.anything(),
    });
    events.expectPublished(InventoryDocumentVoided, { documentId: 'document-1' });
  });
});

describe('InventoryDocumentService: adjustment by count (W5)', () => {
  it('keeps the counted quantity and a preview of the difference in a draft', async () => {
    const { service, tx } = setup();

    await service.createDocument('location-1', adjustment('8'), actor);

    const [line] = tx.inventoryDocument.create.mock.calls[0][0].data.items.create;
    expect(line.countedQuantity).toEqual(D(8));
    expect(line.quantity).toEqual(D(3));
  });

  it('takes the difference from the stock under the lock at posting', async () => {
    const { service, tx, balance, current } = setup();
    const saved = await service.createDocument(
      'location-1',
      adjustment('8'),
      actor,
    );
    // A sale between saving and posting.
    balance.quantityOnHand = D(4);
    balance.stockValue = D(8);

    await service.changeDocumentStatus(saved as never, 'POSTED' as never, actor);

    expect(current().items[0]).toMatchObject({
      quantity: D(4),
      countedQuantity: D(8),
      unitCost: D(2),
      totalCost: D('8.00'),
    });
    expect(tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        type: InventoryMovementType.ADJUSTMENT,
        quantityDelta: D(4),
        quantityAfter: D(8),
      }),
    });
  });

  it('prices a surplus by the line and a shortage by the average cost', async () => {
    const plus = setup();
    await plus.service.createDocument(
      'location-1',
      { ...adjustment('7', '3.50'), post: true },
      actor,
    );
    expect(plus.current().items[0]).toMatchObject({
      unitCost: D('3.5'),
      totalCost: D('7.00'),
    });

    const minus = setup();
    await minus.service.createDocument(
      'location-1',
      { ...adjustment('2'), post: true },
      actor,
    );
    expect(minus.tx.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        quantityDelta: D(-3),
        unitCost: D(2),
      }),
    });
  });

  it('rejects an adjustment where every line matches the stock', async () => {
    const { service, tx } = setup();

    await expect(
      service.createDocument(
        'location-1',
        { ...adjustment('5'), post: true },
        actor,
      ),
    ).rejects.toMatchObject({ errorCode: 'INVENTORY_ADJUSTMENT_NO_CHANGES' });
    expect(tx.inventoryMovement.create).not.toHaveBeenCalled();
  });

  it('skips a matching line and posts the others', async () => {
    const { service, tx, db, products, balance, current } = setup();
    const second = {
      ...balance,
      id: 'balance-2',
      productLocationId: 'pl-2',
      quantityOnHand: D(1),
      stockValue: D(2),
    };
    tx.$queryRaw.mockResolvedValue([balance, second]);
    db.inventoryBalance.findMany.mockResolvedValue([
      { productLocationId: 'pl-1', quantityOnHand: D(5) },
      { productLocationId: 'pl-2', quantityOnHand: D(1) },
    ]);
    products.resolveForInventory.mockResolvedValue(
      ['1', '2'].map((index) => ({
        id: `pl-${index}`,
        productId: `product-${index}`,
        product: { name: `Товар ${index}`, sku: null, unit: ProductUnit.PIECE },
      })),
    );
    const dto = adjustment('8');
    dto.items.push({
      productId: 'product-2',
      countedQuantity: '1',
      unitCost: undefined,
    });

    await service.createDocument('location-1', { ...dto, post: true }, actor);

    expect(tx.inventoryMovement.create).toHaveBeenCalledTimes(1);
    expect(current().status).toBe(InventoryDocumentStatus.POSTED);
    expect(current().items[1].quantity).toEqual(D(0));
  });
});
