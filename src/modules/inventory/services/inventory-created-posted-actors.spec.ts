import { InventoryDocumentType, Prisma, ProductUnit } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { InventoryDocumentItemCalculator } from '../calculators/inventory-document-item.calculator.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import { InventoryDocumentMovementService } from './inventory-document-movement.service.js';
import { InventoryReceiptImportService } from './inventory-receipt-import.service.js';
import { InventoryShortfallReceiptService } from './inventory-shortfall-receipt.service.js';

const actor = { id: 'user-1', name: 'Анна', role: AuditActorRole.OWNER };
const counters = { nextForLocation: vi.fn().mockResolvedValue(5) };
const publisher = { publish: vi.fn().mockResolvedValue(undefined) };

/** Every path that creates a posted document writes who posted it. */
describe('documents created posted write their poster (W1)', () => {
  it('a receipt import', async () => {
    const created: Record<string, unknown>[] = [];
    const tx = {
      inventoryDocument: {
        create: vi.fn(({ data }) => created.push(data)),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 'doc', items: [] }),
      },
      inventoryDocumentItem: { createMany: vi.fn() },
      inventoryBalance: { createMany: vi.fn() },
      inventoryMovement: { createMany: vi.fn() },
    };
    const service = new InventoryReceiptImportService(
      new InventoryDocumentItemCalculator(),
      new InventoryValuationCalculator(),
      { publish: vi.fn() } as never,
      counters as never,
      testDb(),
    );

    await inTransaction(tx, () =>
      service.post(
        'location-1',
        [
          {
            id: 'product-1',
            productLocationId: 'pl-1',
            name: 'Шампунь',
            sku: null,
            unit: ProductUnit.PIECE,
            quantity: '3',
            unitCost: '2.00',
          },
        ],
        'Импорт',
        actor,
        new Date(),
      ),
    );

    expect(created[0]).toMatchObject({
      type: InventoryDocumentType.RECEIPT,
      number: 5,
      createdByName: 'Анна',
      postedById: 'user-1',
      postedByName: 'Анна',
    });
  });

  it('stock found on a sale', async () => {
    const tx = {
      inventoryDocument: {
        create: vi.fn().mockResolvedValue({
          id: 'doc',
          items: [],
          number: 5,
          type: InventoryDocumentType.ADJUSTMENT,
        }),
      },
    };
    const service = new InventoryShortfallReceiptService(
      new InventoryDocumentMovementService(
        new InventoryValuationCalculator(),
        testDb(),
      ),
      { lastPurchaseUnitCosts: vi.fn().mockResolvedValue(new Map()) } as never,
      { publish: publisher.publish } as never,
      counters as never,
      testDb(),
    );

    await inTransaction(tx, () =>
      service.receive(
        'location-1',
        [
          {
            balance: {
              id: 'b-1',
              productLocationId: 'pl-1',
              quantityOnHand: new Prisma.Decimal(2),
              averageUnitCost: new Prisma.Decimal(3),
              stockValue: new Prisma.Decimal(6),
            } as never,
            productId: 'product-1',
            productName: 'Шампунь',
            productSku: null,
            productUnit: ProductUnit.PIECE,
            quantity: new Prisma.Decimal(1),
          },
        ],
        new Date(),
        actor,
      ),
    );

    expect(tx.inventoryDocument.create.mock.calls[0][0].data).toMatchObject({
      type: InventoryDocumentType.ADJUSTMENT,
      postedById: 'user-1',
      postedByName: 'Анна',
    });
  });
});
