import { Prisma, ProductUnit } from '@prisma/client';
import {
  inTransaction,
  testDb,
} from '../../../shared/database/transactions/testing/test-database.js';
import { AuditActorRole } from '../../audit/enums/audit-actor-role.enum.js';
import { InventoryValuationCalculator } from '../calculators/inventory-valuation.calculator.js';
import { InventorySaleLine } from '../interfaces/inventory-sale-line.interface.js';
import { InventorySalesService } from './inventory-sales.service.js';

const actor = { id: 'u-1', name: 'Manager', role: AuditActorRole.OWNER };

function line(quantity: string): InventorySaleLine {
  return {
    orderItemId: 'item-1',
    productLocationId: 'pl-1',
    productId: 'p-1',
    productName: 'Шампунь',
    productSku: null,
    productUnit: ProductUnit.PIECE,
    quantity,
    trackInventory: true,
  };
}

function setup(onHand: string) {
  const balance = {
    id: 'balance-1',
    productLocationId: 'pl-1',
    quantityOnHand: new Prisma.Decimal(onHand),
    averageUnitCost: new Prisma.Decimal('5'),
    stockValue: new Prisma.Decimal(onHand).mul(5),
    updatedAt: new Date(),
  };
  const tx = {
    inventoryMovement: { createMany: vi.fn() },
    inventoryBalance: { update: vi.fn() },
  };
  const shortfalls = {
    // The adjustment brings the stock up to what the sale takes.
    receive: vi.fn((_location, lines: { quantity: Prisma.Decimal }[]) => {
      for (const missing of lines) {
        balance.quantityOnHand = balance.quantityOnHand.plus(missing.quantity);
        balance.stockValue = balance.stockValue.plus(missing.quantity.mul(5));
      }
      return Promise.resolve();
    }),
  };
  const service = new InventorySalesService(
    new InventoryValuationCalculator(),
    { lock: vi.fn().mockResolvedValue(new Map([['pl-1', balance]])) } as never,
    {
      stockBefore: vi.fn().mockReturnValue(new Map()),
      announceDrops: vi.fn(),
    } as never,
    shortfalls as never,
    testDb(),
  );
  return { service, tx, shortfalls, balance };
}

describe('InventorySalesService stock shortfall', () => {
  it('refuses a sale above the stock with what is missing and writes nothing', async () => {
    const { service, tx, shortfalls } = setup('1');
    await expect(
      inTransaction(tx, () =>
        service.postSale('loc-1', 'order-1', new Date(), [line('3')]),
      ),
    ).rejects.toMatchObject({
      errorCode: 'INVENTORY_INSUFFICIENT_STOCK',
      payload: {
        lines: [
          {
            productId: 'p-1',
            productName: 'Шампунь',
            unit: ProductUnit.PIECE,
            missingQuantity: '2',
          },
        ],
      },
    });
    expect(shortfalls.receive).not.toHaveBeenCalled();
    expect(tx.inventoryMovement.createMany).not.toHaveBeenCalled();
  });

  it('sums the lines of one product before it compares with the stock', async () => {
    const { service, tx } = setup('3');
    await expect(
      inTransaction(tx, () =>
        service.postSale('loc-1', 'order-1', new Date(), [
          line('2'),
          { ...line('2'), orderItemId: 'item-2' },
        ]),
      ),
    ).rejects.toMatchObject({
      payload: { lines: [expect.objectContaining({ missingQuantity: '1' })] },
    });
  });

  it('receives the missing quantity first with adjustMissingStock, then sells down to 0', async () => {
    const { service, tx, shortfalls, balance } = setup('1');
    const at = new Date('2026-12-05T10:00:00Z');
    const [cost] = await inTransaction(tx, () =>
      service.postSale('loc-1', 'order-1', at, [line('3')], {
        adjustMissingStock: { actor },
      }),
    );
    expect(shortfalls.receive).toHaveBeenCalledWith(
      'loc-1',
      [
        expect.objectContaining({
          productId: 'p-1',
          quantity: expect.anything(),
        }),
      ],
      at,
      actor,
    );
    expect(shortfalls.receive.mock.calls[0][1][0].quantity.toString()).toBe(
      '2',
    );
    expect(balance.quantityOnHand.toString()).toBe('0');
    expect(cost.lineCost?.toFixed(2)).toBe('15.00');
  });

  it('does not touch untracked products', async () => {
    const { service, tx } = setup('0');
    const costs = await inTransaction(tx, () =>
      service.postSale('loc-1', 'order-1', new Date(), [
        { ...line('5'), trackInventory: false },
      ]),
    );
    expect(costs).toEqual([
      { orderItemId: 'item-1', unitCost: null, lineCost: null },
    ]);
  });
});
